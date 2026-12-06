import { useEffect } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import Lenis from 'lenis';

gsap.registerPlugin(ScrollTrigger, SplitText);

function splitWordsSafe(el: Element | null): HTMLElement[] {
  if (!el) return [];
  try {
    const s = new SplitText(el, { type: 'words,lines', wordsClass: 'word', linesClass: 'line' });
    return (s.words as HTMLElement[]) || [];
  } catch {
    const text = (el.textContent || '').trim();
    el.innerHTML = text
      .split(/\s+/)
      .map((w) => `<span class="word" style="display:inline-block">${w}&nbsp;</span>`)
      .join('');
    return Array.from(el.querySelectorAll<HTMLElement>('.word'));
  }
}

export function useMarketingAnimations(
  containerRef: React.RefObject<HTMLDivElement | null>,
  depsKey: string
) {
  useEffect(() => {
    if (typeof window === 'undefined' || !containerRef.current) return;
    let cancelled = false;
    let lenis: Lenis | null = null;
    let clockInterval: number | null = null;
    const observers: IntersectionObserver[] = [];
    const cleanups: Array<() => void> = [];
    let gsapCtx: gsap.Context | null = null;

    const addListener = (
      target: Window | Document | Element,
      ev: string,
      fn: EventListenerOrEventListenerObject,
      opts?: AddEventListenerOptions
    ) => {
      target.addEventListener(ev, fn, opts);
      cleanups.push(() => target.removeEventListener(ev, fn, opts));
    };

    const bindViewportVisibility = (sec: HTMLElement | null) => {
      if (!sec) return;
      const sync = () => {
        const r = sec.getBoundingClientRect();
        const visible = r.bottom > 0 && r.top < window.innerHeight;
        sec.classList.toggle('is-out-of-section', !visible);
      };
      ScrollTrigger.create({
        trigger: sec,
        start: 'top bottom',
        end: 'bottom top',
        onToggle: (self) => sec.classList.toggle('is-out-of-section', !self.isActive),
        onUpdate: sync,
      });
      sync();
    };

    const init = () => {
      if (cancelled || !containerRef.current) return;
      const root = containerRef.current;
      document.documentElement.classList.add('is-loaded', 'has-scrollbar');

      lenis = new Lenis({ duration: 1.0, smoothWheel: true, wheelMultiplier: 1 });
      lenis.on('scroll', ScrollTrigger.update);
      const tickLenis = (time: number) => lenis?.raf(time * 1000);
      gsap.ticker.add(tickLenis);
      gsap.ticker.lagSmoothing(0);
      cleanups.push(() => gsap.ticker.remove(tickLenis));

      gsapCtx = gsap.context(() => {
        // 1. Floating Home bar shrink + Scrollbar
        if (root.querySelector('.site-head-home')) {
          ScrollTrigger.create({
            start: 180,
            end: 'max',
            onEnter: () => document.documentElement.classList.add('is-nav-small'),
            onLeaveBack: () => document.documentElement.classList.remove('is-nav-small'),
          });
        }

        const sbThumb = root.querySelector<HTMLElement>('.site-scrollbar__thumb');
        const updateScrollbar = () => {
          if (!sbThumb) return;
          const docH = Math.max(document.documentElement.scrollHeight - window.innerHeight, 1);
          const thumbH = Math.max(40, (window.innerHeight / document.documentElement.scrollHeight) * window.innerHeight);
          const maxTop = window.innerHeight - thumbH;
          const ratio = Math.min(1, Math.max(0, window.scrollY / docH));
          sbThumb.style.setProperty('--scrollbar-height', `${thumbH}px`);
          sbThumb.style.setProperty('--scrollbar-top', `${ratio * maxTop}px`);
        };
        addListener(window, 'scroll', updateScrollbar, { passive: true });
        addListener(window, 'resize', updateScrollbar);
        updateScrollbar();

        // 2. s-hero-home: title reveal + orbiting media constellation
        const hero = root.querySelector<HTMLElement>('.s-hero-home');
        if (hero) {
          bindViewportVisibility(hero);
          const heroWords = splitWordsSafe(hero.querySelector('.js-title'));
          if (heroWords.length) {
            gsap.fromTo(
              heroWords,
              { yPercent: 110, opacity: 0 },
              { yPercent: 0, opacity: 1, duration: 0.9, stagger: 0.055, ease: 'power3.out', delay: 0.05 }
            );
          }

          const heroCanvas = hero.querySelector<HTMLCanvasElement>('.js-canvas');
          if (heroCanvas) {
            const ctx2d = heroCanvas.getContext('2d');
            let imgs: string[] = [];
            try {
              imgs = JSON.parse(hero.getAttribute('data-images') || '[]');
            } catch {
              imgs = [];
            }
            const loaded = imgs.map((src, idx) => {
              const im = new Image();
              im.src = src;
              return {
                im,
                angle: (idx / Math.max(imgs.length, 1)) * Math.PI * 2,
                size: 108 + (idx % 3) * 30,
                speed: 0.0017 + (idx % 4) * 0.00045,
              };
            });
            let mx = 0;
            let my = 0;
            let t = 0;
            addListener(window, 'mousemove', (e: Event) => {
              const me = e as MouseEvent;
              mx = (me.clientX / window.innerWidth - 0.5) * 36;
              my = (me.clientY / window.innerHeight - 0.5) * 36;
            });
            const resize = () => {
              const dpr = Math.min(window.devicePixelRatio || 1, 2);
              heroCanvas.width = heroCanvas.offsetWidth * dpr;
              heroCanvas.height = heroCanvas.offsetHeight * dpr;
            };
            resize();
            addListener(window, 'resize', resize);
            const drawHero = () => {
              if (!ctx2d || hero.classList.contains('is-out-of-section')) return;
              const w = heroCanvas.width;
              const h = heroCanvas.height;
              if (!w || !h) return;
              ctx2d.clearRect(0, 0, w, h);
              const dpr = Math.min(window.devicePixelRatio || 1, 2);
              t += 1;
              ctx2d.strokeStyle = 'rgba(255,255,255,0.06)';
              ctx2d.lineWidth = 1;
              for (let i = 1; i < 6; i++) {
                ctx2d.beginPath();
                ctx2d.moveTo((w / 6) * i, 0);
                ctx2d.lineTo((w / 6) * i, h);
                ctx2d.stroke();
              }
              loaded.forEach((item, i) => {
                if (!item.im.complete || !item.im.naturalWidth) return;
                const a = item.angle + t * item.speed;
                const px = w * 0.52 + Math.cos(a) * w * (0.28 + (i % 3) * 0.12) + mx * dpr * ((i % 3) - 1) * 0.5;
                const py = h * 0.44 + Math.sin(a * 1.1) * h * (0.22 + (i % 2) * 0.14) + my * dpr * (i % 2 ? 0.4 : -0.4);
                const sz = item.size * dpr;
                ctx2d.save();
                ctx2d.globalAlpha = 0.82;
                ctx2d.drawImage(item.im, px - sz / 2, py - sz / 2, sz, sz);
                ctx2d.strokeStyle = i % 2 === 0 ? 'rgba(37,99,235,0.45)' : 'rgba(16,185,129,0.45)';
                ctx2d.lineWidth = dpr;
                ctx2d.strokeRect(px - sz / 2, py - sz / 2, sz, sz);
                ctx2d.restore();
              });
            };
            gsap.ticker.add(drawHero);
            cleanups.push(() => gsap.ticker.remove(drawHero));
          }
        }

        // 3. s-message-home
        const msgSec = root.querySelector<HTMLElement>('.s-message-home');
        if (msgSec) {
          bindViewportVisibility(msgSec);
          const m1 = msgSec.querySelector('.js-message-1');
          const m1sub = msgSec.querySelector('.js-sentence-2');
          const m2 = msgSec.querySelector('.js-message-2');
          const msgCanvas = msgSec.querySelector<HTMLCanvasElement>('.js-canvas');
          splitWordsSafe(msgSec.querySelector('.js-sentence-1-text-1'));
          splitWordsSafe(msgSec.querySelector('.js-sentence-1-text-2'));
          const mWords = msgSec.querySelectorAll('.s__message--1 .word');
          gsap.set(m2, { autoAlpha: 0, yPercent: 18 });
          gsap.set(m1sub, { autoAlpha: 0, y: 18 });
          const tl = gsap.timeline({
            scrollTrigger: { trigger: msgSec, start: 'top top', end: 'bottom bottom', scrub: 0.4 },
          });
          tl.fromTo(mWords, { '--scale': 1.18, yPercent: 35, opacity: 0 }, { '--scale': 1, yPercent: 0, opacity: 1, stagger: 0.04, duration: 0.28 }, 0)
            .to(m1sub, { autoAlpha: 1, y: 0, duration: 0.2 }, 0.25)
            .to(m1, { autoAlpha: 0, yPercent: -15, duration: 0.14 }, 0.5)
            .to(m2, { autoAlpha: 1, yPercent: 0, duration: 0.22 }, 0.6)
            .fromTo(msgCanvas, { '--clip-path': 'inset(100% 0% 0% 0%)' }, { '--clip-path': 'inset(0% 0% 0% 0%)', duration: 0.18 }, 0.82);

          if (msgCanvas) {
            const ctx2d = msgCanvas.getContext('2d');
            const resize = () => {
              msgCanvas.width = msgCanvas.offsetWidth;
              msgCanvas.height = msgCanvas.offsetHeight;
              if (ctx2d) {
                ctx2d.fillStyle = '#FFFFFF';
                ctx2d.fillRect(0, 0, msgCanvas.width, msgCanvas.height);
              }
            };
            resize();
            addListener(window, 'resize', resize);
          }
        }

        // 4. s-about-home: SplitText header + 4 parallax cards
        const aboutSec = root.querySelector<HTMLElement>('.s-about-home');
        if (aboutSec) {
          const words = splitWordsSafe(aboutSec.querySelector('.js-title'));
          if (words.length) {
            gsap.fromTo(words, { yPercent: 100, opacity: 0 }, {
              yPercent: 0, opacity: 1, stagger: 0.04, duration: 0.8, ease: 'power3.out',
              scrollTrigger: { trigger: aboutSec.querySelector('.js-header'), start: 'top 80%', once: true },
            });
          }
          aboutSec.querySelectorAll<HTMLElement>('.js-media').forEach((media) => {
            gsap.fromTo(media, { '--clip-path': 'inset(100% 0% 0% 0%)' }, {
              '--clip-path': 'inset(0% 0% 0% 0%)', duration: 0.9, ease: 'power3.out',
              scrollTrigger: { trigger: media, start: 'top 88%', once: true },
            });
            const amp = parseFloat(media.getAttribute('data-lg-parallax-amplitude') || '0.25');
            gsap.to(media, {
              yPercent: -amp * 40,
              ease: 'none',
              scrollTrigger: { trigger: aboutSec.querySelector('.js-medias'), start: 'top bottom', end: 'bottom top', scrub: true },
            });
          });
        }

        // 5. s-education-home: radial orbital cards
        const eduSec = root.querySelector<HTMLElement>('.s-education-home');
        if (eduSec) {
          bindViewportVisibility(eduSec);
          const eduContent = eduSec.querySelector<HTMLElement>('.js-content');
          const courses = Array.from(eduSec.querySelectorAll<HTMLElement>('.js-course'));
          const layoutCourses = (rotOffset: number) => {
            if (!eduContent) return;
            const rect = eduContent.getBoundingClientRect();
            const diag = Math.hypot(rect.width, rect.height) || 320;
            eduSec.style.setProperty('--content-diag', `${diag}px`);
            const radius = Math.max(window.innerWidth < 768 ? 185 : Math.min(window.innerWidth * 0.36, 460), diag * 0.58);
            eduSec.style.setProperty('--radius', `${radius}px`);
            const cx = window.innerWidth / 2;
            const cy = window.innerHeight / 2;
            courses.forEach((c, i) => {
              const baseAngle = (i / Math.max(courses.length, 1)) * Math.PI * 2 + rotOffset;
              const x = cx + Math.cos(baseAngle) * radius;
              const y = cy + Math.sin(baseAngle) * (radius * 0.68);
              c.style.top = '0px';
              c.style.left = '0px';
              c.style.transform = `translate3d(${x - c.offsetWidth / 2}px, ${y - c.offsetHeight / 2}px, 0)`;
            });
          };
          layoutCourses(0);
          addListener(window, 'resize', () => layoutCourses(0));
          const rotState = { angle: 0 };
          gsap.to(rotState, {
            angle: Math.PI * 0.85,
            ease: 'none',
            scrollTrigger: {
              trigger: eduSec,
              start: 'top bottom',
              end: 'bottom top',
              scrub: 0.4,
              onUpdate: () => layoutCourses(rotState.angle),
            },
          });
        }

        // 6. s-features-home: 3D folding stack
        const featSec = root.querySelector<HTMLElement>('.s-features-home');
        if (featSec) {
          bindViewportVisibility(featSec);
          const features = Array.from(featSec.querySelectorAll<HTMLElement>('.js-feature'));
          const total = features.length;
          const updateFeatures = (progress: number) => {
            features.forEach((card, idx) => {
              const segStart = idx / Math.max(total, 1);
              const segEnd = (idx + 0.78) / Math.max(total, 1);
              const localP = Math.min(1, Math.max(0, (progress - segStart) / (segEnd - segStart)));
              const deg = -90 + localP * 90;
              card.style.top = `${10 + idx * 3.5}vh`;
              card.style.transform = `translate3d(0, ${(1 - localP) * 14}vh, ${idx * 2}px) rotateX(${deg}deg)`;
              card.style.opacity = localP > 0.01 ? '1' : '0';
              card.style.zIndex = String(10 + idx);
            });
          };
          updateFeatures(0.14);
          ScrollTrigger.create({
            trigger: featSec,
            start: 'top 60%',
            end: 'bottom 80%',
            scrub: true,
            onUpdate: (self) => updateFeatures(Math.max(0.1, self.progress)),
          });
        }

        // 7. s-community-home: clock + 4 tiles expanding
        const comSec = root.querySelector<HTMLElement>('.s-community-home');
        if (comSec) {
          bindViewportVisibility(comSec);
          const hrs = comSec.querySelector('.js-hours');
          const mins = comSec.querySelector('.js-minutes');
          const secs = comSec.querySelector<HTMLElement>('.js-seconds');
          const updateClock = () => {
            const d = new Date();
            if (hrs) hrs.textContent = String(d.getHours()).padStart(2, '0');
            if (mins) mins.textContent = String(d.getMinutes()).padStart(2, '0');
            if (secs) {
              secs.style.transform = `translate3d(0, ${-((d.getSeconds() + d.getMilliseconds() / 1000) / 60) * 50}%, 0)`;
            }
          };
          updateClock();
          clockInterval = window.setInterval(updateClock, 250);

          const tiles = Array.from(comSec.querySelectorAll<HTMLElement>('.js-tile'));
          const offsets = [[-1.35, -0.92], [1.35, -0.82], [-1.3, 0.85], [1.3, 0.92]];
          const layoutTiles = (p: number) => {
            comSec.style.setProperty('--progress', String(p));
            const vw = window.innerWidth;
            const vh = window.innerHeight;
            const cardW = comSec.querySelector<HTMLElement>('.s__content')?.offsetWidth || 320;
            const spreadX = Math.min(vw * 0.31, cardW * 1.05);
            const spreadY = Math.min(vh * 0.28, cardW * 0.78);
            tiles.forEach((tile, i) => {
              const [ox, oy] = offsets[i % 4];
              const easeP = Math.min(1, Math.max(0.15, p * 1.5));
              tile.style.setProperty('--x', `${vw / 2 - tile.offsetWidth / 2 + ox * spreadX * easeP}px`);
              tile.style.setProperty('--y', `${vh / 2 - tile.offsetHeight / 2 + oy * spreadY * easeP}px`);
              tile.style.setProperty('--scale', String(0.35 + easeP * 0.65));
              tile.style.opacity = String(Math.min(1, easeP * 1.6));
            });
          };
          layoutTiles(0.3);
          ScrollTrigger.create({
            trigger: comSec,
            start: 'top bottom',
            end: 'bottom top',
            scrub: true,
            onUpdate: (self) => layoutTiles(self.progress),
          });
        }

        // 8. s-pricing-home: dynamic SVG border on highlight card
        const pricingSec = root.querySelector<HTMLElement>('.s-pricing-home');
        if (pricingSec) {
          const hi = pricingSec.querySelector<HTMLElement>('.sb-tier--highlight');
          const path = hi?.querySelector<SVGPathElement>('.js-background path');
          if (hi && path) {
            const sizeSvg = (expand: boolean) => {
              const w = hi.offsetWidth || 320;
              const h = hi.offsetHeight || 500;
              const pad = expand ? 14 : 6;
              path.setAttribute('d', `M ${-pad} ${-pad} L ${w + pad} ${-pad} L ${w + pad} ${h + pad} L ${-pad} ${h + pad} Z`);
            };
            sizeSvg(false);
            addListener(hi, 'mouseenter', () => sizeSvg(true));
            addListener(hi, 'mouseleave', () => sizeSvg(false));
            addListener(window, 'resize', () => sizeSvg(false));
          }
        }

        // 9. s-testimonials-home: reveals + connecting curve
        const testSec = root.querySelector<HTMLElement>('.s-testimonials-home');
        if (testSec) {
          const items = testSec.querySelectorAll<HTMLElement>('[data-lg-reveal]');
          const io = new IntersectionObserver(
            (entries) => entries.forEach((en) => { if (en.isIntersecting) en.target.classList.add('is-in'); }),
            { threshold: 0.1 }
          );
          items.forEach((el) => io.observe(el));
          observers.push(io);

          const path = testSec.querySelector<SVGPathElement>('.s__svg .js-path');
          const updatePath = () => {
            if (!path || items.length < 2) return;
            const rSec = testSec.getBoundingClientRect();
            const pts = Array.from(items).map((el) => {
              const r = el.getBoundingClientRect();
              return [r.left - rSec.left + r.width * 0.25, r.top - rSec.top + r.height * 0.5];
            });
            let d = `M ${pts[0][0]} ${pts[0][1]}`;
            for (let i = 1; i < pts.length; i++) {
              const [x1, y1] = pts[i - 1];
              const [x2, y2] = pts[i];
              const cy = (y1 + y2) / 2;
              d += ` C ${x1 - 120} ${cy}, ${x2 + 120} ${cy}, ${x2} ${y2}`;
            }
            path.setAttribute('d', d);
          };
          const tid = window.setTimeout(updatePath, 200);
          cleanups.push(() => window.clearTimeout(tid));
          addListener(window, 'resize', updatePath);
        }

        // 10. s-cta-home: intro wipe + radial card constellation
        const ctaSec = root.querySelector<HTMLElement>('.s-cta-home');
        if (ctaSec) {
          const intro = ctaSec.querySelector<HTMLElement>('.js-intro');
          if (intro) intro.style.setProperty('--strip-width', '120px');
          gsap.fromTo(intro, { '--clip-path': 'inset(0% 0% 0% 0%)' }, {
            '--clip-path': 'inset(0% 0% 100% 0%)',
            ease: 'none',
            scrollTrigger: { trigger: ctaSec, start: 'top top', end: '55% top', scrub: true },
          });
          const ctaCanvas = ctaSec.querySelector<HTMLCanvasElement>('.js-scene .js-canvas');
          if (ctaCanvas) {
            const ctx2d = ctaCanvas.getContext('2d');
            let imgs: string[] = [];
            try { imgs = JSON.parse(ctaSec.getAttribute('data-images') || '[]'); } catch { imgs = []; }
            const loaded = imgs.map((src) => { const im = new Image(); im.src = src; return im; });
            let t = 0;
            const resize = () => {
              ctaCanvas.width = ctaCanvas.offsetWidth;
              ctaCanvas.height = ctaCanvas.offsetHeight;
            };
            resize();
            addListener(window, 'resize', resize);
            const drawCta = () => {
              if (!ctx2d) return;
              const w = ctaCanvas.width;
              const h = ctaCanvas.height;
              if (!w || !h) return;
              ctx2d.clearRect(0, 0, w, h);
              t += 0.003;
              loaded.forEach((im, i) => {
                if (!im.complete || !im.naturalWidth) return;
                const a = (i / Math.max(loaded.length, 1)) * Math.PI * 2 + t;
                const px = w * 0.5 + Math.cos(a) * Math.min(w, h) * 0.4;
                const py = h * 0.5 + Math.sin(a) * Math.min(w, h) * 0.34;
                ctx2d.save();
                ctx2d.globalAlpha = 0.5;
                ctx2d.drawImage(im, px - 55, py - 55, 110, 110);
                ctx2d.restore();
              });
            };
            gsap.ticker.add(drawCta);
            cleanups.push(() => gsap.ticker.remove(drawCta));
          }
        }

        // 11. Secondary pages: s-hero-lp canvas + marquee + slider
        const heroLp = root.querySelector<HTMLCanvasElement>('.s-hero-lp .js-canvas');
        if (heroLp) {
          const parent = heroLp.closest('.s-hero-lp');
          const ctx2d = heroLp.getContext('2d');
          let imgs: string[] = [];
          try { imgs = JSON.parse(parent?.getAttribute('data-images') || '[]'); } catch { imgs = []; }
          const loaded = imgs.map((src) => { const im = new Image(); im.src = src; return im; });
          let t = 0;
          const resize = () => {
            heroLp.width = heroLp.offsetWidth;
            heroLp.height = heroLp.offsetHeight;
          };
          resize();
          addListener(window, 'resize', resize);
          const drawLp = () => {
            if (!ctx2d) return;
            const w = heroLp.width;
            const h = heroLp.height;
            if (!w || !h) return;
            ctx2d.clearRect(0, 0, w, h);
            t += 0.0025;
            loaded.forEach((im, i) => {
              if (!im.complete || !im.naturalWidth) return;
              const a = (i / Math.max(loaded.length, 1)) * Math.PI * 2 + t;
              const px = w * 0.72 + Math.cos(a) * w * 0.16;
              const py = h * 0.5 + Math.sin(a * 1.2) * h * 0.24;
              ctx2d.save();
              ctx2d.globalAlpha = 0.68;
              ctx2d.drawImage(im, px - 52, py - 52, 104, 104);
              ctx2d.restore();
            });
          };
          gsap.ticker.add(drawLp);
          cleanups.push(() => gsap.ticker.remove(drawLp));
        }

        root.querySelectorAll('.b-text-marquee .s__outer').forEach((outer) => {
          gsap.fromTo(outer, { '--x': '0%' }, { '--x': '-50%', duration: 22, repeat: -1, ease: 'none' });
        });

        const slider = root.querySelector<HTMLElement>('.s-content-slider .js-slides');
        if (slider) {
          gsap.to(slider, {
            x: () => -(slider.scrollWidth - (slider.parentElement?.offsetWidth || 900) * 0.55),
            ease: 'none',
            scrollTrigger: { trigger: '.s-content-slider', start: 'top 25%', end: '+=120%', scrub: 0.6 },
          });
        }

        ScrollTrigger.refresh();
      }, root);
    };

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(init);
    } else {
      init();
    }

    return () => {
      cancelled = true;
      if (clockInterval !== null) window.clearInterval(clockInterval);
      observers.forEach((o) => o.disconnect());
      cleanups.forEach((fn) => fn());
      gsapCtx?.revert();
      lenis?.destroy();
    };
  }, [containerRef, depsKey]);
}
