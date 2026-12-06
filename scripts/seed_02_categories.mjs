#!/usr/bin/env node
/**
 * Lawaih — STEP 3: STRICT SCHOLAR-ISOLATED CATEGORY SEEDER
 *
 * Processes `backups/audio_sources_backup.json` strictly ONE category at a time:
 *   Order: naats -> bayans -> azkar -> nasheeds -> tafsir-dars -> radios
 *   (Category 1 `quran` MUST be seeded exclusively by `scripts/seed_01_quran.mjs`.)
 *
 * Non-Negotiable Guarantees:
 *   1. STRICT SCHOLAR ISOLATION: Every track's scholar/reciter is resolved
 *      deterministically from URL folder/path or explicit verified attribution —
 *      never generic host names ("Alahazrat Network", "TheSunniWay", "NaatAudio").
 *   2. STRICT CATEGORY PURITY: Zero Quran bleed, zero cross-category mixing,
 *      strict Ahl-us-Sunnah wal-Jama'ah doctrinal enforcement. Ambiguous items
 *      are NEVER guessed — they are quarantined into `backups/needs_manual_review.json`.
 *   3. TITLE & METADATA HYGIENE: Strips spam future re-uploader dates on deceased
 *      scholars (e.g. "August Bayan 2026"), removes file extensions/underscores/URL
 *      encodings, drops raw YouTube IDs, and deduplicates by normalized URL AND
 *      `(reciter_slug, normalized_title)`.
 *   4. LIVE HEALTH CHECK: Verifies `Range: bytes=0-1023` returns HTTP 200/206 with
 *      `audio/*` (or octet-stream) content-type. Dead/404 URLs are logged to
 *      `backups/dead_audio_urls.json`.
 *   5. REAL DURATION REQUIRED: Non-radio tracks must have `duration_sec > 0`
 *      (uses backup metadata or `ffprobe` fallback; never inserts 0).
 *   6. PER-CATEGORY ANON GATE: After each category insert, verifies live visibility
 *      and purity via the PUBLIC `anon` key before moving on.
 *
 * Usage:
 *   Dry-run classification report (fast, no DB writes):
 *     node scripts/seed_02_categories.mjs --category=all --dry-run
 *
 *   Live single category (recommended sequential execution):
 *     SUPABASE_SERVICE_ROLE_KEY=... node scripts/seed_02_categories.mjs --category=naats
 *
 *   Live all 6 non-Quran categories strictly in order (stops on first gate failure):
 *     SUPABASE_SERVICE_ROLE_KEY=... node scripts/seed_02_categories.mjs --category=all
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const FULL_BACKUP_PATH = path.join(ROOT, 'backups', 'audio_sources_backup.json');
const GZ_BACKUP_PATH = path.join(ROOT, 'backups', 'audio_sources_backup.json.gz');
const SLIM_BACKUP_PATH = path.join(ROOT, 'backups', 'non_quran_audio_backup.json');
const BACKUP_PATH = fs.existsSync(SLIM_BACKUP_PATH)
  ? SLIM_BACKUP_PATH
  : fs.existsSync(FULL_BACKUP_PATH)
    ? FULL_BACKUP_PATH
    : GZ_BACKUP_PATH;
const REVIEW_PATH = path.join(ROOT, 'backups', 'needs_manual_review.json');
const DEAD_URLS_PATH = path.join(ROOT, 'backups', 'dead_audio_urls.json');

const SUPABASE_URL =
  process.env.SUPABASE_URL ||
  process.env.EXPO_PUBLIC_SUPABASE_URL ||
  'https://nnfziizfwyicqfddckyk.supabase.co';

const ANON_KEY =
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5uZnppaXpmd3lpY3FmZGRja3lrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTg2MDcsImV4cCI6MjExMTk3NDYwN30.TULRK4Z_kQVaKJEQ-15wSEK8pKHiDcK0mrNSUBT2brg';

const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

const SEED_ORDER = ['naats', 'bayans', 'azkar', 'nasheeds', 'tafsir-dars', 'radios'];

// ============================================================================
// 1. STRICT AHL-US-SUNNAH DOCTRINAL & CONTENT EXCLUSION RULES
// ============================================================================
const DOCTRINAL_AND_JUNK_BLOCK_RE =
  /\b(deoband|deobandi|tariq\s*jameel|tariq\s*masood|junaid\s*jamshed|makki\s*al?\s*hijazi|maulana[-\s]*makki|wahhabi|salafi|ahl[-\s]*e[-\s]*hadith|zakir\s*naik|engineer\s*muhammad\s*ali\s*mirza|israr\s*ahmed|amin\s*ahsan\s*islahi|tadabbur[-\s]*e[-\s]*quran|ghamid[iy]|shia|rafidi|meer\s*hasan\s*meer|nadeem\s*sarwar|hussaini\s*youth|noha|matam|qadiani|ahmadiyya|mirza\s*ghulam|sherlock\s*holmes|conan\s*doyle|ringtone|islamicringtones|instrumental|music|guitar|piano|drums|qawwali\s*music|spoken\s*word|boonaa\s*mohammed|kamal\s*saleh|musab\s*aladani)\b/i;

const QURAN_TILAWAT_RE =
  /\b(surah\s*\d+|tilawat|qira['’]?at|murattal|mujawwad|rewayat\s*hafs|warsh\s*an\s*nafi|recitation\s+of\s+surah)\b/i;

// Generic website/aggregator names that MUST NEVER be used as scholar profiles
const GENERIC_RECITER_NAMES = new Set([
  'alahazrat network',
  'thesunniway',
  'naataudio',
  'rehmani.net',
  'ahl-us-sunnah scholars',
  'ahle sunnat wal jamaat bralvi',
  'al ameen library',
  'vocals-only nasheed',
  'enarrate',
  'srg',
  'www.forum-islamik.com',
  'shalimar recording company ltd.',
  'aqib alqadri',
  'unknown',
  'other',
  'random',
  '',
]);

// ============================================================================
// 2. CANONICAL VERIFIED SUNNI SCHOLAR & NAAT KHAWAN REGISTRY
//    (Maps URL folder slugs + aliases -> single canonical scholar identity)
// ============================================================================
const CANONICAL_SCHOLARS = {
  // --- Bayans & Classical Sunni Scholars ---
  'allama-khadim-hussain-rizvi': {
    name: 'Allama Khadim Hussain Rizvi',
    slug: 'allama-khadim-hussain-rizvi',
    bio: 'Renowned Sunni scholar, orator, and lover of Khatm-e-Nubuwwat & Imam Ahmad Raza Khan.',
    passedAwayYear: 2020,
    primaryCategory: 'bayans',
  },
  'allama-shah-turab-ul-haq-qadri': {
    name: 'Allama Syed Shah Turab-ul-Haq Qadri',
    slug: 'allama-shah-turab-ul-haq-qadri',
    bio: 'Distinguished Ahl-us-Sunnah scholar and khateeb of Karachi known for Jummah khutbahs and Seerah lectures.',
    passedAwayYear: 2016,
    primaryCategory: 'bayans',
  },
  'mufti-akhtar-raza-khan-azhari': {
    name: 'Mufti Akhtar Raza Khan Azhari (Taajush Shariah)',
    slug: 'mufti-akhtar-raza-khan-azhari',
    bio: 'Grand Mufti of India, Taajush Shariah, great-grandson of Imam Ahmad Raza Khan (Bareilly Sharif).',
    passedAwayYear: 2018,
    primaryCategory: 'bayans',
  },
  'allama-zia-ul-mustafa-qadri': {
    name: 'Allama Zia-ul-Mustafa Qadri (Muhaddith-e-Kabeer)',
    slug: 'allama-zia-ul-mustafa-qadri',
    bio: 'Senior Hadith authority (Muhaddith-e-Kabeer) and classical Ahl-us-Sunnah jurist of Ghosi, India.',
    passedAwayYear: null,
    primaryCategory: 'bayans',
  },
  'mufti-zahid-hussain-al-qadri': {
    name: 'Mufti Zahid Hussain al-Qadri',
    slug: 'mufti-zahid-hussain-al-qadri',
    bio: 'Contemporary Ahl-us-Sunnah scholar delivering English & Urdu lectures on Aqeedah, Fiqh, and Tazkiyah.',
    passedAwayYear: null,
    primaryCategory: 'bayans',
  },
  'allama-kokab-noorani-okarvi': {
    name: 'Allama Kokab Noorani Okarvi',
    slug: 'allama-kokab-noorani-okarvi',
    bio: 'Eminent Sunni scholar, author, and khateeb known for articulate discourses on Aqeedah and Seerah.',
    passedAwayYear: null,
    primaryCategory: 'bayans',
  },
  'maulana-muhammad-shafi-okarvi': {
    name: 'Maulana Muhammad Shafi Okarvi',
    slug: 'maulana-muhammad-shafi-okarvi',
    bio: 'Khateeb-e-Azam Pakistan; classical Sunni scholar renowned for Seerah and Zikr-e-Mustafa speeches.',
    passedAwayYear: 1984,
    primaryCategory: 'bayans',
  },
  'allama-syed-ahmad-saeed-kazmi': {
    name: 'Allama Syed Ahmad Saeed Kazmi',
    slug: 'allama-syed-ahmad-saeed-kazmi',
    bio: 'Ghazali-e-Zaman; towering classical Sunni scholar and Muhaddith of Multan.',
    passedAwayYear: 1986,
    primaryCategory: 'bayans',
  },
  'saqib-raza-mustafai': {
    name: 'Allama Pir Muhammad Saqib Raza Mustafai',
    slug: 'saqib-raza-mustafai',
    bio: 'Founder of Idara-tul-Mustafa; renowned contemporary Sunni orator on Seerah and spiritual reform.',
    passedAwayYear: null,
    primaryCategory: 'bayans',
  },
  'peer-ajmal-raza-qadri': {
    name: 'Pir Muhammad Ajmal Raza Qadri',
    slug: 'peer-ajmal-raza-qadri',
    bio: 'Contemporary Ahl-us-Sunnah scholar known for eloquent Seerah, Sahaba, and Islahi bayans.',
    passedAwayYear: null,
    primaryCategory: 'bayans',
  },
  'qari-muhammad-haneef-multani': {
    name: 'Allama Qari Muhammad Haneef Multani',
    slug: 'qari-muhammad-haneef-multani',
    bio: 'Classical Ahl-us-Sunnah scholar and khateeb celebrated for deeply moving Aqeedah and Miraj bayans.',
    passedAwayYear: 1995,
    primaryCategory: 'bayans',
  },
  'haji-muhammad-imran-attari': {
    name: 'Haji Muhammad Imran Attari',
    slug: 'haji-muhammad-imran-attari',
    bio: 'Nigran-e-Shura of Dawat-e-Islami delivering practical Sunnah and Islahi lectures.',
    passedAwayYear: null,
    primaryCategory: 'bayans',
  },
  'abdul-habib-attari': {
    name: 'Maulana Haji Abdul Habib Attari',
    slug: 'abdul-habib-attari',
    bio: 'Senior scholar of Dawat-e-Islami delivering Sunnah, Fiqh, and spiritual guidance bayans.',
    passedAwayYear: null,
    primaryCategory: 'bayans',
  },
  'muhammad-ilyas-attar-qadri': {
    name: 'Maulana Muhammad Ilyas Attar Qadri',
    slug: 'muhammad-ilyas-attar-qadri',
    bio: 'Ameer-e-Ahl-e-Sunnat; founder of Dawat-e-Islami.',
    passedAwayYear: null,
    primaryCategory: 'bayans',
  },
  'suleman-misbahi': {
    name: 'Allama Suleman Misbahi',
    slug: 'suleman-misbahi',
    bio: 'Ahl-us-Sunnah scholar and speaker on Aqeedah, Seerah, and classical Sunni scholarship.',
    passedAwayYear: null,
    primaryCategory: 'bayans',
  },
  'mufti-abid-hussain-qadri': {
    name: 'Mufti Abid Hussain Qadri',
    slug: 'mufti-abid-hussain-qadri',
    bio: 'Ahl-us-Sunnah scholar and speaker on Seerah, Fiqh, and Islamic jurisprudence.',
    passedAwayYear: null,
    primaryCategory: 'bayans',
  },
  'maulana-mujeeb-ali-qadri': {
    name: 'Maulana Mujeeb Ali Qadri',
    slug: 'maulana-mujeeb-ali-qadri',
    bio: 'Ahl-us-Sunnah scholar delivering classical discourses on Aqeedah and Seerah.',
    passedAwayYear: null,
    primaryCategory: 'bayans',
  },
  'maulana-shakeel-qadri': {
    name: 'Maulana Shakeel Qadri',
    slug: 'maulana-shakeel-qadri',
    bio: 'Ahl-us-Sunnah scholar and khateeb.',
    passedAwayYear: null,
    primaryCategory: 'bayans',
  },
  'maulana-taj-nawab-razavi': {
    name: 'Maulana Taj Nawab Razavi',
    slug: 'maulana-taj-nawab-razavi',
    bio: 'Ahl-us-Sunnah Razavi scholar and speaker.',
    passedAwayYear: null,
    primaryCategory: 'bayans',
  },
  'mufti-syed-rizwan-shafai': {
    name: 'Mufti Syed Rizwan Shafai',
    slug: 'mufti-syed-rizwan-shafai',
    bio: 'Verified Ahl-us-Sunnah scholar delivering Shafi\'i & Sunni discourses.',
    passedAwayYear: null,
    primaryCategory: 'bayans',
  },
  'mufti-faiz-ahmed-owaisi': {
    name: 'Allama Mufti Faiz Ahmed Owaisi',
    slug: 'mufti-faiz-ahmed-owaisi',
    bio: 'Prolific Ahl-us-Sunnah Muhaddith and jurist of Bahawalpur.',
    passedAwayYear: 2010,
    primaryCategory: 'bayans',
  },
  'maulana-sageer-ahmed-jokhanpuri': {
    name: 'Maulana Sageer Ahmed Jokhanpuri',
    slug: 'maulana-sageer-ahmed-jokhanpuri',
    bio: 'Ahl-us-Sunnah scholar and khateeb.',
    passedAwayYear: null,
    primaryCategory: 'bayans',
  },
  'maulana-shahid-raza-naimi': {
    name: 'Maulana Shahid Raza Naimi',
    slug: 'maulana-shahid-raza-naimi',
    bio: 'Senior Ahl-us-Sunnah scholar and khateeb in the United Kingdom.',
    passedAwayYear: 2022,
    primaryCategory: 'bayans',
  },
  'allama-arshad-ul-qadri': {
    name: 'Allama Arshad-ul-Qadri',
    slug: 'allama-arshad-ul-qadri',
    bio: 'Renowned Ahl-us-Sunnah scholar, author, and founder of Sunni institutions.',
    passedAwayYear: 2002,
    primaryCategory: 'bayans',
  },
  'mufti-asjad-raza-khan': {
    name: 'Mufti Asjad Raza Khan Qadri',
    slug: 'mufti-asjad-raza-khan',
    bio: 'Qazi-ul-Quzzat fil Hind; son and successor of Taajush Shariah Mufti Akhtar Raza Khan.',
    passedAwayYear: null,
    primaryCategory: 'bayans',
  },
  'mufti-shareef-ul-haq-amjadi': {
    name: 'Mufti Shareef-ul-Haq Amjadi (Sharih-e-Bukhari)',
    slug: 'mufti-shareef-ul-haq-amjadi',
    bio: 'Sharih-e-Bukhari; eminent classical Ahl-us-Sunnah jurist and author of Nuzhat-ul-Qari.',
    passedAwayYear: 2000,
    primaryCategory: 'bayans',
  },
  'mufti-mustafa-raza-khan': {
    name: 'Mufti Mustafa Raza Khan (Mufti-e-Azam Hind)',
    slug: 'mufti-mustafa-raza-khan',
    bio: 'Mufti-e-Azam Hind; illustrious son and successor of Imam Ahmad Raza Khan.',
    passedAwayYear: 1981,
    primaryCategory: 'bayans',
  },
  'mufti-ahmad-yar-khan-naeemi': {
    name: 'Mufti Ahmad Yar Khan Naeemi (Hakeem-ul-Ummat)',
    slug: 'mufti-ahmad-yar-khan-naeemi',
    bio: 'Hakeem-ul-Ummat; renowned mufassir and author of Tafsir Naeemi & Mirat-ul-Manajih.',
    passedAwayYear: 1971,
    primaryCategory: 'bayans',
  },
  'maulana-afthab-cassim-razvi': {
    name: 'Maulana Afthab Cassim Razvi',
    slug: 'maulana-afthab-cassim-razvi',
    bio: 'Ahl-us-Sunnah scholar, translator, and founder of Imam Mustafa Raza Research Centre.',
    passedAwayYear: null,
    primaryCategory: 'bayans',
  },
  'maulana-abdul-mustafa-hashmati': {
    name: 'Maulana Abdul Mustafa Hashmati',
    slug: 'maulana-abdul-mustafa-hashmati',
    bio: 'Ahl-us-Sunnah scholar and orator.',
    passedAwayYear: null,
    primaryCategory: 'bayans',
  },

  // --- Tafsir & Structured Dars Series ---
  'mufti-asif-abdullah-qadri': {
    name: 'Mufti Asif Abdullah Qadri',
    slug: 'mufti-asif-abdullah-qadri',
    bio: 'Ahl-us-Sunnah scholar known for complete structured Tafseer-e-Quran lessons.',
    passedAwayYear: null,
    primaryCategory: 'tafsir-dars',
  },
  'dar-ul-ifta-alahazrat-dars': {
    name: 'Dar-ul-Ifta Ahl-us-Sunnah (Dars Series)',
    slug: 'dar-ul-ifta-alahazrat-dars',
    bio: 'Structured Ahl-us-Sunnah Dars-e-Fiqh, Bahar-e-Shariat, Dars-e-Hadees, and Dars-e-Taraveeh series.',
    passedAwayYear: null,
    primaryCategory: 'tafsir-dars',
  },

  // --- Naat Khawans (Pure Vocal Naat, Hamd, Manqabat, Salam) ---
  'owais-raza-qadri': {
    name: 'Alhaj Muhammad Owais Raza Qadri',
    slug: 'owais-raza-qadri',
    bio: 'Bulbul-e-Madina; world-renowned Sunni Naat Khawan reciting classical Kalam-e-Raza and Naat Sharif.',
    passedAwayYear: null,
    primaryCategory: 'naats',
  },
  'sayyid-abdul-wasi-barkati': {
    name: 'Sayyid Abdul Wasi Barkati',
    slug: 'sayyid-abdul-wasi-barkati',
    bio: 'Acclaimed Sunni Naat Khawan reciting classical Razavi and Barkati kalams.',
    passedAwayYear: null,
    primaryCategory: 'naats',
  },
  'muhammad-rafique-qadri': {
    name: 'Muhammad Rafique Qadri',
    slug: 'muhammad-rafique-qadri',
    bio: 'Renowned Sunni Naat Khawan reciting soulful Naat Sharif and Manqabat.',
    passedAwayYear: null,
    primaryCategory: 'naats',
  },
  'qari-zafar-iqbal-mecci': {
    name: 'Qari Zafar Iqbal Mecci',
    slug: 'qari-zafar-iqbal-mecci',
    bio: 'Classical Ahl-us-Sunnah Naat Khawan and Qari.',
    passedAwayYear: null,
    primaryCategory: 'naats',
  },
  'junaid-raza-khan': {
    name: 'Junaid Raza Khan',
    slug: 'junaid-raza-khan',
    bio: 'Sunni Naat Khawan reciting classical Naat Sharif and Kalam-e-Ala Hazrat.',
    passedAwayYear: null,
    primaryCategory: 'naats',
  },
  'mushtaq-qadri-attari': {
    name: 'Alhaj Muhammad Mushtaq Qadri Attari',
    slug: 'mushtaq-qadri-attari',
    bio: 'Beloved classical Sunni Naat Khawan of Dawat-e-Islami.',
    passedAwayYear: 2002,
    primaryCategory: 'naats',
  },
  'syed-fasihuddin-soharwardi': {
    name: 'Syed Fasihuddin Soharwardi',
    slug: 'syed-fasihuddin-soharwardi',
    bio: 'Legendary Pakistani Sunni Naat Khawan celebrated for pure vocal Naat Sharif.',
    passedAwayYear: null,
    primaryCategory: 'naats',
  },
  'nisar-ahmad-marfani': {
    name: 'Nisar Ahmad Marfani',
    slug: 'nisar-ahmad-marfani',
    bio: 'Classical Sunni Naat Khawan.',
    passedAwayYear: null,
    primaryCategory: 'naats',
  },
  'muhammad-hassan-raza-ashrafi': {
    name: 'Muhammad Hassan Raza Ashrafi',
    slug: 'muhammad-hassan-raza-ashrafi',
    bio: 'Sunni Naat Khawan reciting Hamd, Naat Sharif, and Munajat.',
    passedAwayYear: null,
    primaryCategory: 'naats',
  },
  'asad-iqbal-kalkattawi': {
    name: 'Asad Iqbal Kalkattawi',
    slug: 'asad-iqbal-kalkattawi',
    bio: 'Renowned Indian Ahl-us-Sunnah Naat Khawan.',
    passedAwayYear: null,
    primaryCategory: 'naats',
  },
  'abdul-rauf-qadri': {
    name: 'Abdul Rauf Qadri',
    slug: 'abdul-rauf-qadri',
    bio: 'Sunni Naat Khawan reciting classical Naat Sharif.',
    passedAwayYear: null,
    primaryCategory: 'naats',
  },
  'syed-zaman-ali-jafri': {
    name: 'Syed Zaman Ali Jafri',
    slug: 'syed-zaman-ali-jafri',
    bio: 'Sunni Naat Khawan.',
    passedAwayYear: null,
    primaryCategory: 'naats',
  },
  'gufran-raza-khan': {
    name: 'Gufran Raza Khan',
    slug: 'gufran-raza-khan',
    bio: 'Sunni Naat Khawan reciting Kalam-e-Ala Hazrat.',
    passedAwayYear: null,
    primaryCategory: 'naats',
  },
  'atif-raza-khan': {
    name: 'Atif Raza Khan',
    slug: 'atif-raza-khan',
    bio: 'Sunni Naat Khawan.',
    passedAwayYear: null,
    primaryCategory: 'naats',
  },
  'zabeeb-masood': {
    name: 'Hafiz Zabeeb Masood Shah',
    slug: 'zabeeb-masood',
    bio: 'Renowned Pakistani Sunni Naat Khawan.',
    passedAwayYear: null,
    primaryCategory: 'naats',
  },
  'hafiz-tahir-qadri': {
    name: 'Hafiz Tahir Qadri',
    slug: 'hafiz-tahir-qadri',
    bio: 'Popular Sunni Naat Khawan known for pure vocal Naat albums.',
    passedAwayYear: null,
    primaryCategory: 'naats',
  },
  'azam-chishti': {
    name: 'Qari Muhammad Azam Chishti',
    slug: 'azam-chishti',
    bio: 'Classical Sunni Naat Khawan and Qari.',
    passedAwayYear: 1993,
    primaryCategory: 'naats',
  },
  'syed-manzoor-ul-kounain': {
    name: 'Syed Manzoor-ul-Kounain Shah',
    slug: 'syed-manzoor-ul-kounain',
    bio: 'Eminent classical Pakistani Sunni Naat Khawan.',
    passedAwayYear: 2019,
    primaryCategory: 'naats',
  },
  'syed-salman-kounain': {
    name: 'Syed Salman Kounain Shah',
    slug: 'syed-salman-kounain',
    bio: 'Sunni Naat Khawan.',
    passedAwayYear: null,
    primaryCategory: 'naats',
  },
  'khurshid-ahmad': {
    name: 'Alhaj Khurshid Ahmad',
    slug: 'khurshid-ahmad',
    bio: 'Iconic classical Pakistani Sunni Naat Khawan.',
    passedAwayYear: 2007,
    primaryCategory: 'naats',
  },
  'muhammad-ali-zahoori': {
    name: 'Alhaj Muhammad Ali Zahoori',
    slug: 'muhammad-ali-zahoori',
    bio: 'Classical Pakistani Sunni Naat Khawan and poet.',
    passedAwayYear: 1999,
    primaryCategory: 'naats',
  },
  'hafiz-ahmad-raza-qadri': {
    name: 'Hafiz Ahmad Raza Qadri',
    slug: 'hafiz-ahmad-raza-qadri',
    bio: 'Sunni Naat Khawan.',
    passedAwayYear: null,
    primaryCategory: 'naats',
  },
  'ghulam-fareed-chishti': {
    name: 'Ghulam Fareed Chishti',
    slug: 'ghulam-fareed-chishti',
    bio: 'Sunni Naat Khawan.',
    passedAwayYear: null,
    primaryCategory: 'naats',
  },
  'saifullah-abbasi': {
    name: 'Saifullah Abbasi',
    slug: 'saifullah-abbasi',
    bio: 'Sunni Naat Khawan.',
    passedAwayYear: null,
    primaryCategory: 'naats',
  },
  'abdul-sattar-niazi': {
    name: 'Alhaj Abdul Sattar Niazi',
    slug: 'abdul-sattar-niazi',
    bio: 'Classical Pakistani Sunni Naat Khawan.',
    passedAwayYear: 2014,
    primaryCategory: 'naats',
  },
  'sabir-raza-azhari': {
    name: 'Sabir Raza Azhari',
    slug: 'sabir-raza-azhari',
    bio: 'Sunni Naat Khawan.',
    passedAwayYear: null,
    primaryCategory: 'naats',
  },

  // --- Azkar & Masnoon Duas ---
  'sheikh-fares-abbad': {
    name: 'Sheikh Fares Abbad',
    slug: 'sheikh-fares-abbad',
    bio: 'Renowned Qari reciting authentic Morning & Evening Masnoon Azkar.',
    passedAwayYear: null,
    primaryCategory: 'azkar',
  },
  'ahmed-bukhatir': {
    name: 'Ahmed Bukhatir',
    slug: 'ahmed-bukhatir',
    bio: 'Vocals-only Islamic Dua and Nasheed reciter.',
    passedAwayYear: null,
    primaryCategory: 'azkar',
  },
  'masnoon-azkar-and-durood': {
    name: 'Masnoon Azkar & Durood Sharif',
    slug: 'masnoon-azkar-and-durood',
    bio: 'Authentic Sunnah Morning & Evening Azkar, Azaan, and Durood Sharif recordings.',
    passedAwayYear: null,
    primaryCategory: 'azkar',
  },

  // --- Vocals-Only Nasheeds ---
  'omar-esa': {
    name: 'Omar Esa',
    slug: 'omar-esa',
    bio: 'Vocals-only Islamic Nasheed artist (zero musical instruments).',
    passedAwayYear: null,
    primaryCategory: 'nasheeds',
  },
  'osama-al-salman': {
    name: 'Osama Al-Salman',
    slug: 'osama-al-salman',
    bio: 'Arabic vocals-only Nasheed reciter.',
    passedAwayYear: null,
    primaryCategory: 'nasheeds',
  },
  'abu-asim-nasheed': {
    name: 'Abu Asim',
    slug: 'abu-asim-nasheed',
    bio: 'Arabic vocals-only Nasheed reciter.',
    passedAwayYear: null,
    primaryCategory: 'nasheeds',
  },
  'vocals-only-nasheed-archive': {
    name: 'Vocals-Only Islamic Nasheeds',
    slug: 'vocals-only-nasheed-archive',
    bio: 'Curated instrument-free (acapella) Islamic Nasheed recordings.',
    passedAwayYear: null,
    primaryCategory: 'nasheeds',
  },

  // --- 24/7 Live Radio ---
  'lawaih-live-radio': {
    name: 'Lawaih 24/7 Live Radio',
    slug: 'lawaih-live-radio',
    bio: 'Continuous 24/7 verified Ahl-us-Sunnah Quran & Haramain live audio streams.',
    passedAwayYear: null,
    primaryCategory: 'radios',
  },
};

// Deterministic folder-to-scholar maps
const ALAHAZRAT_SPEECH_FOLDER_MAP = {
  'khadim-hussain-rizvi': 'allama-khadim-hussain-rizvi',
  shahsaheb: 'allama-shah-turab-ul-haq-qadri',
  akhtarraza: 'mufti-akhtar-raza-khan-azhari',
  kokabnoorani: 'allama-kokab-noorani-okarvi',
  shafiokarvi: 'maulana-muhammad-shafi-okarvi',
  saeedkazmi: 'allama-syed-ahmad-saeed-kazmi',
  abidsheikh: 'mufti-abid-hussain-qadri',
  mujeebali: 'maulana-mujeeb-ali-qadri',
  shakeelqadri: 'maulana-shakeel-qadri',
  tajnawabrazavi: 'maulana-taj-nawab-razavi',
  'mufti-syed-rizwan-shafai': 'mufti-syed-rizwan-shafai',
};

const ALAHAZRAT_NAAT_FOLDER_MAP = {
  oqadri: 'owais-raza-qadri',
  zmecci: 'qari-zafar-iqbal-mecci',
  'junaid-raza-khan': 'junaid-raza-khan',
  mqadri: 'mushtaq-qadri-attari',
  s_f_soharwardi: 'syed-fasihuddin-soharwardi',
  nisar: 'nisar-ahmad-marfani',
  mhashrafi: 'muhammad-hassan-raza-ashrafi',
};

const TSW_FOLDER_MAP = {
  'sayyid abdul wasi barkati': { scholar: 'sayyid-abdul-wasi-barkati', category: 'naats' },
  'muhammad rafique qadri': { scholar: 'muhammad-rafique-qadri', category: 'naats' },
  'asad iqbal': { scholar: 'asad-iqbal-kalkattawi', category: 'naats' },
  'abdul rauf qadri': { scholar: 'abdul-rauf-qadri', category: 'naats' },
  'mufti akhtar rida khan': { scholar: 'mufti-akhtar-raza-khan-azhari', category: 'naats' },
  'syed zaman ali jafri': { scholar: 'syed-zaman-ali-jafri', category: 'naats' },
  'gufran raza khan': { scholar: 'gufran-raza-khan', category: 'naats' },
  'atif raza khan': { scholar: 'atif-raza-khan', category: 'naats' },
  'junaid raza khan': { scholar: 'junaid-raza-khan', category: 'naats' },
  'sabir-raza-azhari': { scholar: 'sabir-raza-azhari', category: 'naats' },
  'qaid-e-millat-mufti-asjad-raza-khan': { scholar: 'mufti-asjad-raza-khan', category: 'naats' },

  'mufti zahid hussain al-qadri': { scholar: 'mufti-zahid-hussain-al-qadri', category: 'bayans' },
  'allamah zia ul mustafa muhaddith e kabeer': { scholar: 'allama-zia-ul-mustafa-qadri', category: 'bayans' },
  'allamah-zia-ul-mustafa': { scholar: 'allama-zia-ul-mustafa-qadri', category: 'bayans' },
  'allamah mufti akhtar rida khan taaj al-shariah': { scholar: 'mufti-akhtar-raza-khan-azhari', category: 'bayans' },
  'mawlana sageer ahmed jokhanpuri': { scholar: 'maulana-sageer-ahmed-jokhanpuri', category: 'bayans' },
  'allamah mufti faiz ahmed owaisi': { scholar: 'mufti-faiz-ahmed-owaisi', category: 'bayans' },
  'allamah shah turab al haq': { scholar: 'allama-shah-turab-ul-haq-qadri', category: 'bayans' },
  'mawlana shahid raza': { scholar: 'maulana-shahid-raza-naimi', category: 'bayans' },
  'allamah arshadul qadri': { scholar: 'allama-arshad-ul-qadri', category: 'bayans' },
  'mawlana afthab cassim': { scholar: 'maulana-afthab-cassim-razvi', category: 'bayans' },
  'mawlana shakeel qadiri': { scholar: 'maulana-shakeel-qadri', category: 'bayans' },
  'mawlana abdul mustafa hashmati radolvi': { scholar: 'maulana-abdul-mustafa-hashmati', category: 'bayans' },
  'allamah mufti shareef al haq amjadi': { scholar: 'mufti-shareef-ul-haq-amjadi', category: 'bayans' },
  'allamah mustafa rida khan mufti e aazam': { scholar: 'mufti-mustafa-raza-khan', category: 'bayans' },
  'mufti ahmed yaar khan naeemi': { scholar: 'mufti-ahmad-yar-khan-naeemi', category: 'bayans' },
  'mawlana asjad rida khan shehzada e taajush shariah': { scholar: 'mufti-asjad-raza-khan', category: 'bayans' },
};

const NAATAUDIO_FOLDER_MAP = {
  saqibrazamustafai: { scholar: 'saqib-raza-mustafai', category: 'bayans' },
  'ajmal-raza-qadri': { scholar: 'peer-ajmal-raza-qadri', category: 'bayans' },
  'abdul-habib-attari': { scholar: 'abdul-habib-attari', category: 'bayans' },
  owaisrazaqadri: { scholar: 'owais-raza-qadri', category: 'naats' },
  zabeebmasood: { scholar: 'zabeeb-masood', category: 'naats' },
  syedfaseehuddinsuhurwardi: { scholar: 'syed-fasihuddin-soharwardi', category: 'naats' },
  azamchishti: { scholar: 'azam-chishti', category: 'naats' },
  syedmanzoorulkounainshah: { scholar: 'syed-manzoor-ul-kounain', category: 'naats' },
  syedsalmankounainshah: { scholar: 'syed-salman-kounain', category: 'naats' },
  khurshidahmad: { scholar: 'khurshid-ahmad', category: 'naats' },
  muhammadalizahoori: { scholar: 'muhammad-ali-zahoori', category: 'naats' },
  hafizahmedrazaqadri: { scholar: 'hafiz-ahmad-raza-qadri', category: 'naats' },
  'ghulam-fareed-chishti': { scholar: 'ghulam-fareed-chishti', category: 'naats' },
  'saifullah-abbasi': { scholar: 'saifullah-abbasi', category: 'naats' },
  'abdul-sattar-niazi': { scholar: 'abdul-sattar-niazi', category: 'naats' },
};

const ZAINAXES_SCHOLAR_MAP = {
  'allama khadim hussain rizvi': 'allama-khadim-hussain-rizvi',
  'saqib raza mustafai': 'saqib-raza-mustafai',
  'suleman misbahi': 'suleman-misbahi',
  'haji muhammad imran attari': 'haji-muhammad-imran-attari',
  'peer ajmal raza qadri': 'peer-ajmal-raza-qadri',
  'muhammad ilyas attar qadri': 'muhammad-ilyas-attar-qadri',
};

// Cross-scholar attribution guards: if title explicitly names a DIFFERENT scholar, reject!
const OTHER_SCHOLAR_SIGNATURES = [
  { slug: 'owais-raza-qadri', re: /\bowais\s+raza\s+qadri\b/i },
  { slug: 'allama-khadim-hussain-rizvi', re: /\bkhadim\s+hussain\s+rizvi\b/i },
  { slug: 'saqib-raza-mustafai', re: /\bsaqib\s+raza\s+mustafai\b/i },
  { slug: 'peer-ajmal-raza-qadri', re: /\bajmal\s+raza\s+qadri\b/i },
  { slug: 'syed-fasihuddin-soharwardi', re: /\bfas[ei]+h[\s-]*ud[\s-]*din\s+s[ou]h[au]rwardi\b/i },
  { slug: 'hafiz-tahir-qadri', re: /\bhafiz\s+tahir\s+qadri\b/i },
  { slug: 'allama-shah-turab-ul-haq-qadri', re: /\bshah\s+turab[\s-]*ul[\s-]*haq\b/i },
  { slug: 'mufti-akhtar-raza-khan-azhari', re: /\bakhtar\s+r[ai][zd]a\s+khan\b/i },
  { slug: 'qari-muhammad-haneef-multani', re: /\bhaneef\s+multani\b/i },
  { slug: 'haji-muhammad-imran-attari', re: /\bimran\s+attari\b/i },
];

// ============================================================================
// 3. TITLE & METADATA HYGIENE
// ============================================================================
function isRawYoutubeIdTitle(t) {
  const compact = t.replace(/[\s_-]+/g, '');
  if (compact.length >= 10 && compact.length <= 12 && /^[A-Za-z0-9]+$/.test(compact)) {
    const hasMixedCaseAndDigit = /[A-Z]/.test(compact) && /[a-z]/.test(compact) && /\d/.test(compact);
    if (hasMixedCaseAndDigit) return true;
  }
  return /^p\d{2,4}$/i.test(t.trim()) || /^\d{1,4}$/.test(t.trim());
}

function cleanTrackTitle(rawTitle, scholarMeta, audioUrl) {
  let t = String(rawTitle || '').trim();
  try {
    t = decodeURIComponent(t);
  } catch {
    // ignore malformed URI sequences
  }

  // Decode URL-style plus signs & remove file extensions
  t = t
    .replace(/\+/g, ' ')
    .replace(/\.(mp3|m4a|ogg|wav|flac|aac)\b/gi, '')
    .replace(/\[YT2mp3\.info\]/gi, '')
    .replace(/\(Official\s+(Nasheed\s+)?Video\)/gi, '')
    .replace(/\(64kbps\)|\(128kbps\)|\(320kbps\)/gi, '')
    .replace(/\bMP3\s+Naat\s+Shareef\b/gi, '')
    .replace(/[_]+/g, ' ')
    .replace(/^\d{1,3}[.\-_\s]+(?=[A-Za-z])/, '') // strip leading "001 ", "08. ", "32 "
    .replace(/\s*\|\s*Vocals\s+Only\b/gi, ' (Vocals Only)')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s\-|:]+|[\s\-|:]+$/g, '')
    .trim();

  // Strip spam YouTube re-uploader dates (e.g., "August Bayan 2026", "New Bayan 2025", future years)
  const currentYear = new Date().getFullYear();
  t = t
    .replace(
      /\b(new|latest|emotional|special|full)?\s*(january|february|march|april|may|june|july|august|september|october|november|december)\s+(bayan|speech|naat)?\s*(202[1-9]|203\d)\b/gi,
      ''
    )
    .replace(/\b(new\s+)?bayan\s+(202[1-9]|203\d)\b/gi, '')
    .trim();

  // If scholar passed away, strip any impossible post-death year spam
  if (scholarMeta?.passedAwayYear) {
    t = t.replace(/\b(20\d{2})\b/g, (match) => {
      const yr = Number(match);
      return yr > scholarMeta.passedAwayYear ? '' : match;
    });
  } else {
    t = t.replace(/\b(20\d{2})\b/g, (match) => {
      const yr = Number(match);
      return yr > currentYear ? '' : match;
    });
  }

  t = t
    .replace(/\s*\(\s*\)\s*/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s\-|:]+|[\s\-|:]+$/g, '')
    .trim();

  // Fallback to clean filename if raw title was a bare code like "P037"
  if (!t || t.length < 3 || isRawYoutubeIdTitle(t)) {
    try {
      const pathname = decodeURIComponent(new URL(audioUrl).pathname);
      const base = pathname.split('/').pop() || '';
      const fromFile = base
        .replace(/\.(mp3|m4a|ogg|wav)$/i, '')
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .replace(/[+_]+/g, ' ')
        .replace(/-/g, ' ')
        .replace(/\s{2,}/g, ' ')
        .trim();
      if (fromFile.length >= 4 && !isRawYoutubeIdTitle(fromFile)) {
        t = fromFile;
      }
    } catch {
      // ignore
    }
  }

  return t;
}

function normalizeUrlForDedup(url) {
  try {
    const u = new URL(url);
    return `${u.hostname.toLowerCase()}${decodeURIComponent(u.pathname).toLowerCase().replace(/\/+$/, '')}`;
  } catch {
    return String(url || '').toLowerCase().trim();
  }
}

function normalizeTitleForDedup(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06FF]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// ============================================================================
// 4. DETERMINISTIC SCHOLAR + CATEGORY CLASSIFIER (NEVER GUESSES!)
// ============================================================================
function resolveStrictScholarAndCategory(item) {
  const audioUrl = String(item.audio_320k_url || item.audio_64k_url || item.audio_url || '').trim();
  if (!audioUrl || !/^https?:\/\//i.test(audioUrl)) {
    return { status: 'skip', reason: 'missing_audio_url' };
  }

  const rawSlug = String(item.category_slug || item.suggested_category_slug || '').toLowerCase().trim();
  if (rawSlug === 'quran' || rawSlug === 'quran-tilawat' || rawSlug === 'quran_tilawat') {
    return { status: 'skip', reason: 'quran_handled_by_seed_01_quran' };
  }

  const hay = `${item.title || ''} ${item.reciter_name || item.scholar_name || ''} ${item.album_or_collection || ''} ${audioUrl}`;
  if (DOCTRINAL_AND_JUNK_BLOCK_RE.test(hay)) {
    return { status: 'skip', reason: 'doctrinal_or_non_islamic_excluded' };
  }

  // Drop non-mp3/m4a/ogg junk or weird formats
  if (/\.ogg$/i.test(audioUrl)) {
    // OGG has poor Safari/iOS compatibility; skip duplicate .ogg mirrors if mp3 exists
    return { status: 'review', reason: 'ogg_format_skipped_for_ios_compat' };
  }

  let parsed;
  try {
    parsed = new URL(audioUrl);
  } catch {
    return { status: 'skip', reason: 'invalid_url' };
  }

  const host = parsed.hostname.toLowerCase();
  const segs = parsed.pathname
    .split('/')
    .filter(Boolean)
    .map((s) => {
      try {
        return decodeURIComponent(s);
      } catch {
        return s;
      }
    });

  let scholarSlug = null;
  let category = null;

  // --- SOURCE 1: www.alahazrat.info ---
  if (host.includes('alahazrat.info')) {
    const rootDir = (segs[0] || '').toLowerCase();
    const subDir = (segs[1] || '').toLowerCase();

    if (rootDir === 'speeches' && ALAHAZRAT_SPEECH_FOLDER_MAP[subDir]) {
      scholarSlug = ALAHAZRAT_SPEECH_FOLDER_MAP[subDir];
      category = 'bayans';
    } else if (rootDir === 'naats' && ALAHAZRAT_NAAT_FOLDER_MAP[subDir]) {
      scholarSlug = ALAHAZRAT_NAAT_FOLDER_MAP[subDir];
      category = 'naats';
    } else if (
      rootDir === 'dars-e-fiqah' ||
      rootDir === 'dars-e-bahar-e-shariat' ||
      rootDir === 'dars-e-taraveeh' ||
      rootDir === 'dars-e-hadees'
    ) {
      scholarSlug = 'dar-ul-ifta-alahazrat-dars';
      category = 'tafsir-dars';
    } else if (rootDir === 'mehfil' && subDir === 'azan') {
      scholarSlug = 'masnoon-azkar-and-durood';
      category = 'azkar';
    } else {
      return { status: 'review', reason: `alahazrat_ambiguous_folder:${rootDir}/${subDir}` };
    }
  }

  // --- SOURCE 2: cdn.thesunniway.com ---
  else if (host.includes('thesunniway.com')) {
    const rootDir = (segs[0] || '').toLowerCase();
    const scholarFolderRaw = (segs[1] || '').replace(/\+/g, ' ').trim().toLowerCase();
    if (scholarFolderRaw === 'other' || rootDir === '_staging') {
      return { status: 'review', reason: `thesunniway_generic_folder:${rootDir}/${scholarFolderRaw}` };
    }
    const mapped = TSW_FOLDER_MAP[scholarFolderRaw];
    if (!mapped) {
      return { status: 'review', reason: `thesunniway_unmapped_scholar:${scholarFolderRaw}` };
    }
    scholarSlug = mapped.scholar;
    // Enforce URL directory category truth (Naat/ -> naats, Speeches/ -> bayans)
    if (rootDir === 'naat' || rootDir === 'naats') category = 'naats';
    else if (rootDir === 'speeches') category = 'bayans';
    else category = mapped.category;
  }

  // --- SOURCE 3: naataudio.com ---
  else if (host.includes('naataudio.com')) {
    const rootDir = (segs[0] || '').toLowerCase();
    const subDir = (segs[1] || '').toLowerCase();
    if (rootDir !== 'downloads' || !NAATAUDIO_FOLDER_MAP[subDir]) {
      return { status: 'review', reason: `naataudio_unverified_or_generic_folder:${rootDir}/${subDir}` };
    }
    const mapped = NAATAUDIO_FOLDER_MAP[subDir];
    scholarSlug = mapped.scholar;
    category = mapped.category;
  }

  // --- SOURCE 4: lawaihmedia.zainaxes.com ---
  else if (host.includes('lawaihmedia.zainaxes.com')) {
    const rootDir = (segs[0] || '').toLowerCase();
    const subDir = (segs[1] || '').toLowerCase();
    const rawReciter = String(item.reciter_name || item.scholar_name || '').trim().toLowerCase();
    if (rootDir === 'audio' && subDir === 'bayans' && ZAINAXES_SCHOLAR_MAP[rawReciter]) {
      scholarSlug = ZAINAXES_SCHOLAR_MAP[rawReciter];
      category = 'bayans';
    } else {
      return { status: 'review', reason: `zainaxes_unattributed_folder:${rootDir}/${subDir}:${rawReciter}` };
    }
  }

  // --- SOURCE 5: archive.org (Strict Allowlist of Verified Sunni Collections ONLY) ---
  else if (host.includes('archive.org')) {
    const itemId = (segs[1] || '').toLowerCase();
    const rawReciter = String(item.reciter_name || item.scholar_name || '').trim().toLowerCase();

    if (itemId === 'audiobayansbyzainaxes' && ZAINAXES_SCHOLAR_MAP[rawReciter]) {
      scholarSlug = ZAINAXES_SCHOLAR_MAP[rawReciter];
      category = 'bayans';
    } else if (itemId === 'qarihaneefmultani' || itemId === 'maulanaqarihaneefmultanibayaans') {
      scholarSlug = 'qari-muhammad-haneef-multani';
      category = 'bayans';
    } else if (itemId === 'muftiakhtarrazakhanalqadrispeeches') {
      scholarSlug = 'mufti-akhtar-raza-khan-azhari';
      category = 'bayans';
    } else if (itemId === 'alahazrat.netallamasyedshahturab-ul-haqqadrijumasermons') {
      scholarSlug = 'allama-shah-turab-ul-haq-qadri';
      category = 'bayans';
    } else if (itemId === 'naatsofrasool-ul-allahhafiztahirquadrialbums' || itemId === 'naatsofrasool-ul-allahhafiztahirquadrialbums' || itemId === 'naatsofrasool-ul-allahhafiztahirqadrialbums') {
      scholarSlug = 'hafiz-tahir-qadri';
      category = 'naats';
    } else if (itemId === 'khushgawarzindagicompletetafseer-e-quranbymuftiasifabdullahqadri') {
      scholarSlug = 'mufti-asif-abdullah-qadri';
      category = 'tafsir-dars';
    } else if (itemId === 'azkar_alsabah_w_almsaa') {
      scholarSlug = 'sheikh-fares-abbad';
      category = 'azkar';
    } else if (itemId === 'dua-ahmedbukhatir') {
      scholarSlug = 'ahmed-bukhatir';
      category = 'azkar';
    } else if (itemId.includes('omar-esa') && /vocals?\s*only/i.test(hay)) {
      scholarSlug = 'omar-esa';
      category = 'nasheeds';
    } else if (itemId === 'anasheed-osama-salman') {
      scholarSlug = 'osama-al-salman';
      category = 'nasheeds';
    } else if (itemId === 'alyateem_202506') {
      scholarSlug = 'abu-asim-nasheed';
      category = 'nasheeds';
    } else if (itemId === 'mixvocalonlynasheeds' && /vocals?\s*only/i.test(hay)) {
      scholarSlug = 'vocals-only-nasheed-archive';
      category = 'nasheeds';
    } else {
      return { status: 'review', reason: `archive_org_unverified_collection:${itemId}` };
    }
  }

  // --- ANY OTHER HOST -> Quarantine for manual review (never guess) ---
  else {
    return { status: 'review', reason: `unlisted_host:${host}` };
  }

  const scholarMeta = CANONICAL_SCHOLARS[scholarSlug];
  if (!scholarMeta || GENERIC_RECITER_NAMES.has(scholarMeta.name.toLowerCase())) {
    return { status: 'review', reason: `missing_canonical_scholar:${scholarSlug}` };
  }

  // Hard Quran-bleed check (except structured Tafsir/Dars)
  if (category !== 'tafsir-dars' && QURAN_TILAWAT_RE.test(item.title || '')) {
    return { status: 'review', reason: 'possible_quran_bleed' };
  }

  // Strict scholar-isolation cross-check: reject if title explicitly attributes to ANOTHER scholar
  const titleStr = String(item.title || '');
  for (const sig of OTHER_SCHOLAR_SIGNATURES) {
    if (sig.slug !== scholarSlug && sig.re.test(titleStr)) {
      return { status: 'review', reason: `cross_scholar_mismatch:url=${scholarSlug},title=${sig.slug}` };
    }
  }

  // Cross-category title contradiction checks
  if (category === 'naats' && /\b(bayan|speech|khutbah|sawal\s*o\s*jawab|lecture|tafsir|tafseer)\b/i.test(titleStr)) {
    return { status: 'review', reason: 'bayan_or_tafsir_in_naats' };
  }
  if (
    category === 'bayans' &&
    /\b(naat\s*sharif|manqabat|hamd\s*sharif)\b/i.test(titleStr) &&
    !/\b(bayan|speech|khutbah|dars|taqreer)\b/i.test(titleStr)
  ) {
    return { status: 'review', reason: 'naat_in_bayans' };
  }

  // Clean title & reject unusable junk titles
  const cleanTitle = cleanTrackTitle(item.title, scholarMeta, audioUrl);
  if (!cleanTitle || cleanTitle.length < 3 || isRawYoutubeIdTitle(cleanTitle)) {
    return { status: 'review', reason: `uncleanable_or_youtube_id_title:${item.title}` };
  }

  return {
    status: 'ok',
    category,
    scholarSlug,
    scholarMeta,
    cleanTitle,
    audioUrl,
    durationSec: Math.round(Number(item.duration_sec) || 0),
    coverUrl: item.cover_url || null,
    isFeatured: Boolean(item.is_featured),
  };
}

// ============================================================================
// 5. LIVE HEALTH CHECK (Range: bytes=0-1023 + audio/*) & FFPROBE DURATION
// ============================================================================
async function healthCheckAudio(url, isRadio = false) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), isRadio ? 10000 : 12000);
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: isRadio
        ? { 'User-Agent': 'LawaihAudioVerifier/3.0', 'Icy-MetaData': '0' }
        : { Range: 'bytes=0-1023', 'User-Agent': 'LawaihAudioVerifier/3.0' },
    });
    clearTimeout(timer);
    // Abort body stream immediately after inspecting headers (essential for infinite radio streams!)
    try {
      res.body?.cancel();
    } catch {
      // ignore
    }

    const ct = (res.headers.get('content-type') || '').toLowerCase();
    const okStatus = res.status === 200 || res.status === 206;
    const isHtmlError = ct.includes('text/html') || ct.includes('application/xml') || ct.includes('application/json');
    const okAudio =
      !isHtmlError &&
      (ct.includes('audio/') ||
        ct.includes('application/octet-stream') ||
        ct.includes('video/mp4') ||
        ct === '');

    return {
      ok: okStatus && okAudio,
      status: res.status,
      contentType: ct,
    };
  } catch (err) {
    return { ok: false, status: 0, contentType: '', error: err.message };
  }
}

async function probeDurationWithFfprobe(url) {
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', url],
      { timeout: 12000 }
    );
    const sec = Math.round(parseFloat(String(stdout || '').trim()));
    return Number.isFinite(sec) && sec > 0 ? sec : 0;
  } catch {
    return 0;
  }
}

async function runPool(items, concurrency, fn) {
  const results = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (true) {
      const idx = cursor;
      cursor += 1;
      if (idx >= items.length) break;
      results[idx] = await fn(items[idx], idx);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, items.length)) }, () => worker()));
  return results;
}

// ============================================================================
// 6. SUPABASE REST HELPERS
// ============================================================================
async function sbRest(key, method, pathAndQuery, body = null, extraHeaders = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${pathAndQuery}`, {
    method,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
      ...extraHeaders,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const countHeader = res.headers.get('content-range') || '';
  const total = countHeader.includes('/') ? Number(countHeader.split('/')[1]) : null;
  const txt = await res.text();
  if (!res.ok) {
    throw new Error(`Supabase ${method} ${pathAndQuery} failed (${res.status}): ${txt.slice(0, 320)}`);
  }
  return { data: txt ? JSON.parse(txt) : null, total, status: res.status };
}

function stableExternalId(category, normalizedUrl) {
  const hash = crypto.createHash('sha1').update(`${category}|${normalizedUrl}`).digest('hex').slice(0, 20);
  return `lawaih-v3-${category}-${hash}`;
}

function loadJsonArray(filePath) {
  if (!fs.existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return Array.isArray(parsed?.items) ? parsed.items : [];
  } catch {
    return [];
  }
}

function saveDeduplicatedLog(filePath, newItems, keyFn) {
  const existing = loadJsonArray(filePath);
  const map = new Map();
  for (const x of existing) map.set(keyFn(x), x);
  for (const x of newItems) map.set(keyFn(x), x);
  const merged = Array.from(map.values());
  fs.writeFileSync(
    filePath,
    JSON.stringify({ generated_at: new Date().toISOString(), count: merged.length, items: merged }, null, 2),
    'utf8'
  );
  return merged.length;
}

// ============================================================================
// 7. PER-CATEGORY ANON-KEY VERIFICATION GATE
// ============================================================================
async function verifyCategoryGateWithAnonKey(category) {
  const res = await sbRest(
    ANON_KEY,
    'GET',
    `public_verified_tracks?category_slug=eq.${encodeURIComponent(category)}&select=id,title,surah_number,duration_sec,is_live_stream,reciter_name,reciter_slug&limit=1000`,
    null,
    { Prefer: 'count=exact' }
  );
  const rows = Array.isArray(res.data) ? res.data : [];
  const total = typeof res.total === 'number' ? res.total : rows.length;

  if (total === 0) {
    throw new Error(`GATE FAILED [${category}]: public_verified_tracks (anon) returned 0 rows!`);
  }

  // Assert zero Quran bleed
  const quranBleed = rows.filter((r) => r.surah_number !== null || QURAN_TILAWAT_RE.test(r.title || ''));
  if (quranBleed.length > 0 && category !== 'tafsir-dars') {
    throw new Error(`GATE FAILED [${category}]: Found ${quranBleed.length} Quran-bleed rows!`);
  }

  // Assert duration hygiene
  if (category === 'radios') {
    const badRadio = rows.filter((r) => !r.is_live_stream || Number(r.duration_sec) !== 0);
    if (badRadio.length > 0) {
      throw new Error(`GATE FAILED [radios]: Found ${badRadio.length} radio rows with invalid live_stream/duration_sec.`);
    }
  } else {
    const badDur = rows.filter((r) => !(Number(r.duration_sec) > 0));
    if (badDur.length > 0) {
      throw new Error(`GATE FAILED [${category}]: Found ${badDur.length} tracks with duration_sec <= 0.`);
    }
  }

  // Assert zero generic website reciter names
  const genericRecs = rows.filter((r) => GENERIC_RECITER_NAMES.has(String(r.reciter_name || '').toLowerCase()));
  if (genericRecs.length > 0) {
    throw new Error(`GATE FAILED [${category}]: Found ${genericRecs.length} tracks linked to generic reciter names.`);
  }

  const scholarCounts = {};
  for (const r of rows) {
    scholarCounts[r.reciter_name] = (scholarCounts[r.reciter_name] || 0) + 1;
  }
  const topScholars = Object.entries(scholarCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([name, cnt]) => `${name} (${cnt})`)
    .join(', ');

  console.log(`[GATE PASS:${category}] ✅ ${total} live verified rows via anon key · Top scholars: ${topScholars}`);
}

// ============================================================================
// 8. SEED SINGLE CATEGORY
// ============================================================================
async function processCategory(targetCategory, backup, options) {
  const { isDryRun, skipHealthCheck, probeDurations, maxItems } = options;
  console.log(`\n====================================================================`);
  console.log(`CATEGORY: ${targetCategory.toUpperCase()} (${isDryRun ? 'DRY-RUN' : 'LIVE SEED'})`);
  console.log(`====================================================================`);

  // --- SPECIAL CASE: RADIOS ---
  if (targetCategory === 'radios') {
    const rawStreams = (backup.live_streams || []).filter(
      (s) => s.stream_url && /^https?:\/\//i.test(s.stream_url) && !DOCTRINAL_AND_JUNK_BLOCK_RE.test(`${s.title} ${s.subtitle || ''}`)
    );

    const deadLogs = [];
    let verifiedStreams = rawStreams;

    if (!skipHealthCheck) {
      console.log(`[radios] Probing ${rawStreams.length} 24/7 radio streams (HTTP 200)...`);
      const checks = await runPool(rawStreams, 4, async (s) => ({
        stream: s,
        check: await healthCheckAudio(s.stream_url, true),
      }));
      verifiedStreams = [];
      for (const { stream, check } of checks) {
        if (check.ok) {
          console.log(`  [ALIVE] ${stream.title} · HTTP ${check.status} (${check.contentType || 'stream'})`);
          verifiedStreams.push(stream);
        } else {
          console.log(`  [DEAD ] ${stream.title} · HTTP ${check.status} (${check.error || check.contentType})`);
          deadLogs.push({
            category: 'radios',
            title: stream.title,
            url: stream.stream_url,
            http_status: check.status,
            content_type: check.contentType,
          });
        }
      }
      if (deadLogs.length > 0) {
        saveDeduplicatedLog(DEAD_URLS_PATH, deadLogs, (x) => x.url);
      }
    }

    if (isDryRun) {
      console.log(`[radios] ✅ DRY-RUN: ${verifiedStreams.length}/${rawStreams.length} live radio streams ready.`);
      return;
    }

    // 1. Upsert into public.live_streams
    await sbRest(
      SERVICE_KEY,
      'POST',
      'live_streams?on_conflict=slug',
      verifiedStreams.map((s, idx) => ({
        slug: s.slug,
        title: s.title,
        subtitle: s.subtitle || '24/7 Verified Ahl-us-Sunnah Live Stream',
        stream_url: s.stream_url,
        cover_url: s.cover_url || null,
        category: 'radios',
        is_verified_sunni: true,
        is_active: true,
        sort_order: s.sort_order ?? idx + 1,
      })),
      { Prefer: 'resolution=merge-duplicates,return=minimal' }
    );

    // 2. Also seed into public.tracks (category_slug='radios', is_live_stream=true, duration_sec=0)
    //    so public_verified_tracks exposes all 7 categories uniformly
    const catRes = await sbRest(SERVICE_KEY, 'GET', 'categories?slug=eq.radios&select=id');
    const radioCatId = catRes.data[0].id;
    const radioReciterMeta = CANONICAL_SCHOLARS['lawaih-live-radio'];
    let radioReciterId = (await sbRest(SERVICE_KEY, 'GET', `reciters?slug=eq.${radioReciterMeta.slug}&select=id`)).data?.[0]?.id;
    if (!radioReciterId) {
      const created = await sbRest(SERVICE_KEY, 'POST', 'reciters', {
        name: radioReciterMeta.name,
        slug: radioReciterMeta.slug,
        bio: radioReciterMeta.bio,
        verified_badge: true,
        is_verified_sunni: true,
        monthly_listeners_display: '24/7 Live Streams',
      });
      radioReciterId = created.data[0].id;
    }

    await sbRest(SERVICE_KEY, 'DELETE', 'tracks?category_slug=eq.radios', null, { Prefer: 'return=minimal' });
    await sbRest(
      SERVICE_KEY,
      'POST',
      'tracks?on_conflict=external_id',
      verifiedStreams.map((s) => ({
        external_id: stableExternalId('radios', normalizeUrlForDedup(s.stream_url)),
        title: s.title,
        reciter_id: radioReciterId,
        category_id: radioCatId,
        category_slug: 'radios',
        surah_number: null,
        quran_com_reciter_id: null,
        ayah_timestamps: null,
        is_live_stream: true,
        album_or_collection: '24/7 Live Islamic Radios',
        cover_url: s.cover_url || null,
        audio_320k_url: s.stream_url,
        audio_64k_url: s.stream_url,
        duration_sec: 0,
        genre_tags: ['radios', 'live'],
        status: 'live',
        is_verified_sunni: true,
        is_quarantined: false,
        is_featured: true,
      })),
      { Prefer: 'resolution=merge-duplicates,return=minimal' }
    );

    await verifyCategoryGateWithAnonKey('radios');
    return;
  }

  // --- NON-RADIO CATEGORIES (naats, bayans, azkar, nasheeds, tafsir-dars) ---
  const combined = [...(backup.tracks || []), ...(backup.hardcoded_tracks || [])];
  const candidates = [];
  const manualReview = [];
  const seenUrls = new Set();
  const seenScholarTitle = new Set();

  for (const raw of combined) {
    const verdict = resolveStrictScholarAndCategory(raw);
    if (verdict.status === 'review') {
      manualReview.push({
        id: raw.id || null,
        title: raw.title || null,
        legacy_category_slug: raw.category_slug || raw.suggested_category_slug || null,
        legacy_scholar: raw.reciter_name || raw.scholar_name || null,
        audio_url: raw.audio_320k_url || raw.audio_64k_url || raw.audio_url || null,
        duration_sec: raw.duration_sec || 0,
        reason: verdict.reason,
      });
      continue;
    }
    if (verdict.status !== 'ok' || verdict.category !== targetCategory) continue;

    const normUrl = normalizeUrlForDedup(verdict.audioUrl);
    const titleKey = `${verdict.scholarSlug}|${normalizeTitleForDedup(verdict.cleanTitle)}`;
    if (seenUrls.has(normUrl) || seenScholarTitle.has(titleKey)) continue;
    seenUrls.add(normUrl);
    seenScholarTitle.add(titleKey);

    candidates.push({ ...verdict, normUrl });
  }

  const reviewTotal = saveDeduplicatedLog(
    REVIEW_PATH,
    manualReview,
    (x) => `${x.audio_url || ''}|${x.title || ''}`
  );

  const slice = candidates.slice(0, maxItems);
  const byScholarPreview = {};
  for (const c of slice) {
    byScholarPreview[c.scholarMeta.name] = (byScholarPreview[c.scholarMeta.name] || 0) + 1;
  }
  const withDur = slice.filter((c) => c.durationSec > 0).length;
  const zeroDur = slice.length - withDur;

  console.log(
    `[${targetCategory}] Strict candidates: ${slice.length} unique tracks (${withDur} have duration_sec > 0, ${zeroDur} need ffprobe) | Scholars: ${Object.keys(byScholarPreview).length} | Manual review queue total: ${reviewTotal}`
  );
  console.log(
    `[${targetCategory}] Top scholars:`,
    Object.entries(byScholarPreview)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([n, c]) => `${n} (${c})`)
      .join(', ')
  );

  // Live HTTP 200/206 + audio/* health check + real duration enforcement
  let ready = [];
  const deadUrls = [];
  const noDurReview = [];

  if (!skipHealthCheck) {
    console.log(`[${targetCategory}] Running live Range: bytes=0-1023 health checks on ${slice.length} URLs...`);
    let checked = 0;
    await runPool(slice, 12, async (item) => {
      const check = await healthCheckAudio(item.audioUrl, false);
      checked += 1;
      if (checked % 150 === 0 || checked === slice.length) {
        console.log(`  [${targetCategory}] Checked ${checked}/${slice.length}...`);
      }
      if (!check.ok) {
        deadUrls.push({
          category: targetCategory,
          scholar: item.scholarMeta.name,
          title: item.cleanTitle,
          url: item.audioUrl,
          http_status: check.status,
          content_type: check.contentType,
          error: check.error || null,
        });
        return;
      }

      let dur = item.durationSec;
      if (dur <= 0 && probeDurations) {
        dur = await probeDurationWithFfprobe(item.audioUrl);
      }
      if (dur <= 0) {
        noDurReview.push({
          title: item.cleanTitle,
          legacy_category_slug: targetCategory,
          legacy_scholar: item.scholarMeta.name,
          audio_url: item.audioUrl,
          duration_sec: 0,
          reason: 'zero_duration_after_probe',
        });
        return;
      }
      ready.push({ ...item, durationSec: dur });
    });

    const totalDead = saveDeduplicatedLog(DEAD_URLS_PATH, deadUrls, (x) => x.url);
    if (noDurReview.length > 0) {
      saveDeduplicatedLog(REVIEW_PATH, noDurReview, (x) => `${x.audio_url}|${x.title}`);
    }
    console.log(
      `[${targetCategory}] Health check complete: ${ready.length} ALIVE + valid duration | ${deadUrls.length} DEAD logged (total dead log: ${totalDead}) | ${noDurReview.length} skipped (0s duration)`
    );
  } else {
    ready = slice.filter((x) => x.durationSec > 0);
    console.log(`[${targetCategory}] (Dry-run fast mode) ${ready.length} tracks with duration_sec > 0 ready for health check.`);
  }

  if (isDryRun) {
    console.log(`[${targetCategory}] ✅ DRY-RUN COMPLETE.`);
    return;
  }

  if (ready.length === 0) {
    throw new Error(`[${targetCategory}] 0 healthy tracks passed verification — aborting before insert!`);
  }

  // Upsert required canonical reciters in Supabase
  const catRes = await sbRest(SERVICE_KEY, 'GET', `categories?slug=eq.${encodeURIComponent(targetCategory)}&select=id`);
  if (!catRes.data?.[0]?.id) {
    throw new Error(`Category "${targetCategory}" not found in Supabase. Run p10_clean_slate_audio_rebuild.sql first.`);
  }
  const categoryId = catRes.data[0].id;

  const existingReciters = await sbRest(SERVICE_KEY, 'GET', 'reciters?select=id,slug&limit=1000');
  const reciterIdBySlug = new Map((existingReciters.data || []).map((r) => [String(r.slug || '').toLowerCase(), r.id]));

  const neededSlugs = Array.from(new Set(ready.map((r) => r.scholarSlug)));
  for (const slug of neededSlugs) {
    if (reciterIdBySlug.has(slug)) continue;
    const meta = CANONICAL_SCHOLARS[slug];
    const created = await sbRest(SERVICE_KEY, 'POST', 'reciters', {
      name: meta.name,
      slug: meta.slug,
      bio: meta.bio,
      verified_badge: true,
      is_verified_sunni: true,
      monthly_listeners_display: 'Verified Ahl-us-Sunnah Scholar',
    });
    reciterIdBySlug.set(slug, created.data[0].id);
  }

  // Wipe existing rows for THIS single category only before clean insert (idempotent)
  await sbRest(SERVICE_KEY, 'DELETE', `tracks?category_slug=eq.${encodeURIComponent(targetCategory)}`, null, {
    Prefer: 'return=minimal',
  });

  const rowsToInsert = ready.map((item) => ({
    external_id: stableExternalId(targetCategory, item.normUrl),
    title: item.cleanTitle,
    reciter_id: reciterIdBySlug.get(item.scholarSlug),
    category_id: categoryId,
    category_slug: targetCategory,
    surah_number: null,
    quran_com_reciter_id: null,
    ayah_timestamps: null,
    is_live_stream: false,
    album_or_collection: `${item.scholarMeta.name} — ${targetCategory.toUpperCase()}`,
    cover_url: item.coverUrl,
    audio_320k_url: item.audioUrl,
    audio_64k_url: item.audioUrl,
    duration_sec: item.durationSec,
    genre_tags: [targetCategory],
    status: 'live',
    is_verified_sunni: true,
    is_quarantined: false,
    is_featured: item.isFeatured,
  }));

  const CHUNK = 150;
  for (let i = 0; i < rowsToInsert.length; i += CHUNK) {
    await sbRest(
      SERVICE_KEY,
      'POST',
      'tracks?on_conflict=external_id',
      rowsToInsert.slice(i, i + CHUNK),
      { Prefer: 'resolution=merge-duplicates,return=minimal' }
    );
  }

  console.log(`[${targetCategory}] ✅ Inserted ${rowsToInsert.length} clean tracks into public.tracks.`);
  await verifyCategoryGateWithAnonKey(targetCategory);
}

async function main() {
  const args = process.argv.slice(2);
  const catArg = args.find((a) => a.startsWith('--category='));
  const target = catArg ? catArg.split('=')[1].trim().toLowerCase() : '';
  const isDryRun = args.includes('--dry-run') || !SERVICE_KEY;
  const skipHealthCheck = isDryRun && !args.includes('--verify-urls');
  const probeDurations = !args.includes('--no-ffprobe');
  const limitArg = args.find((a) => a.startsWith('--limit='));
  const maxItems = limitArg ? parseInt(limitArg.split('=')[1], 10) : Infinity;

  if (!target || (target !== 'all' && !SEED_ORDER.includes(target))) {
    console.error(
      `Usage: node scripts/seed_02_categories.mjs --category=<${SEED_ORDER.join('|')}|all> [--dry-run] [--verify-urls] [--limit=N]`
    );
    process.exit(1);
  }

  if (!fs.existsSync(BACKUP_PATH)) {
    throw new Error(`Missing ${BACKUP_PATH}. Run "node scripts/backup_audio_sources.mjs" first.`);
  }

  if (!SERVICE_KEY && !args.includes('--dry-run')) {
    console.warn('[Step 3] SUPABASE_SERVICE_ROLE_KEY not set — running in --dry-run classification mode.');
  }

  const rawBuf = fs.readFileSync(BACKUP_PATH);
  const backup = JSON.parse(
    BACKUP_PATH.endsWith('.gz') ? zlib.gunzipSync(rawBuf).toString('utf8') : rawBuf.toString('utf8')
  );
  const categoriesToRun = target === 'all' ? SEED_ORDER : [target];

  for (const cat of categoriesToRun) {
    await processCategory(cat, backup, {
      isDryRun,
      skipHealthCheck,
      probeDurations,
      maxItems,
    });
  }

  console.log('\n[Step 3] ✅ Completed requested categories:', categoriesToRun.join(' -> '));
}

main().catch((err) => {
  console.error('\n[Step 3] ❌ FAILED:', err.message || err);
  process.exit(1);
});
