import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  ALL_OFFLINE_CITIES,
  findNearestOfflineCity,
  PAKISTAN_CITIES,
  searchOfflineCities,
} from '../src/modules/salah/data/pakistanCities';
import {
  computeDailySalahSchedule,
  computePrayerProgress,
  computeSilentWindowsForDay,
  computeTahajjudStart,
  DEFAULT_FARD_CONFIGS,
  DEFAULT_MINUTE_OFFSETS,
  FARD_PRAYER_ORDER,
  formatHHMM,
  REMINDER_LEAD_MIN,
  resolveJamaatTime,
  SILENT_BUFFER_MIN,
} from '../src/modules/salah/salahEngine';
import {
  cityRecordToLocation,
  resolveCoordinatesOffline,
} from '../src/modules/salah/locationService';
import {
  applyPrayerMinuteOffset,
  applyToggleAllNamazAlarms,
  applyToggleNaflAlarm,
  applyUpdateFardConfig,
  areAllNamazAlarmsEnabled,
  createInitialSalahState,
  toCalculationConfig,
} from '../src/modules/salah/salahStore';
import {
  buildSevenDayReminderPlan,
  buildSevenDaySilentPlan,
} from '../src/modules/salah/salahScheduler';

const TEST_CITIES = ['Layyah', 'Lahore', 'Karachi', 'Islamabad', 'Peshawar', 'Quetta'] as const;

test('100% offline Karachi 18°/18° Hanafi calculations succeed for 6 Pakistan cities with zero network calls', () => {
  const originalFetch = globalThis.fetch;
  // Assert zero network calls happen during calculation or city resolution
  (globalThis as unknown as { fetch: unknown }).fetch = () => {
    throw new Error('Network fetch must never be called by offline Salah engine');
  };

  try {
    const sampleDate = new Date(2026, 3, 15, 12, 0, 0, 0); // April 15, 2026 local noon

    for (const cityName of TEST_CITIES) {
      const city = PAKISTAN_CITIES.find((c) => c.name === cityName);
      assert.ok(city, `City ${cityName} must exist in offline Pakistan directory`);

      const hanafi = computeDailySalahSchedule(
        {
          latitude: city.lat,
          longitude: city.lng,
          preset: 'SUNNI_PK_HANAFI',
          madhab: 'hanafi',
          minuteOffsets: DEFAULT_MINUTE_OFFSETS,
        },
        sampleDate
      );

      const shafii = computeDailySalahSchedule(
        {
          latitude: city.lat,
          longitude: city.lng,
          preset: 'SUNNI_PK_HANAFI',
          madhab: 'shafii',
          minuteOffsets: DEFAULT_MINUTE_OFFSETS,
        },
        sampleDate
      );

      // Strict chronological ordering of Fard prayers
      assert.ok(hanafi.fard.fajr.getTime() < hanafi.makruh.sunrise.start.getTime(), `${cityName} Fajr < Sunrise`);
      assert.ok(hanafi.makruh.sunrise.start.getTime() < hanafi.fard.dhuhr.getTime(), `${cityName} Sunrise < Dhuhr`);
      assert.ok(hanafi.fard.dhuhr.getTime() < hanafi.fard.asr.getTime(), `${cityName} Dhuhr < Asr`);
      assert.ok(hanafi.fard.asr.getTime() < hanafi.fard.maghrib.getTime(), `${cityName} Asr < Maghrib`);
      assert.ok(hanafi.fard.maghrib.getTime() < hanafi.fard.isha.getTime(), `${cityName} Maghrib < Isha`);

      // Hanafi Asr (Mithl Thani / 2x shadow) must be strictly later than Shafi'i Asr (1x shadow)
      const asrDeltaMin = (hanafi.fard.asr.getTime() - shafii.fard.asr.getTime()) / 60_000;
      assert.ok(
        asrDeltaMin >= 35 && asrDeltaMin <= 85,
        `${cityName} Hanafi Asr should be 35-85 min later than Shafi'i, got ${asrDeltaMin.toFixed(1)}m`
      );

      // Makruh windows exact math
      assert.equal(
        hanafi.makruh.sunrise.end.getTime() - hanafi.makruh.sunrise.start.getTime(),
        15 * 60_000,
        `${cityName} Sunrise forbidden window must be +15m`
      );
      assert.equal(
        hanafi.fard.dhuhr.getTime() - hanafi.makruh.zawal.start.getTime(),
        10 * 60_000,
        `${cityName} Zawal starts 10m before Dhuhr`
      );
      assert.equal(
        hanafi.fard.maghrib.getTime() - hanafi.makruh.sunset.start.getTime(),
        10 * 60_000,
        `${cityName} Sunset (Ghurub) starts 10m before Maghrib`
      );

      // Nawafil windows exact math
      assert.equal(
        hanafi.nawafil.ishraq.start.getTime() - hanafi.makruh.sunrise.start.getTime(),
        20 * 60_000,
        `${cityName} Ishraq starts Sunrise + 20m`
      );
      assert.equal(
        hanafi.nawafil.chasht.start.getTime(),
        hanafi.nawafil.ishraq.start.getTime(),
        `${cityName} Chasht starts at Sunrise + 20m`
      );
      assert.equal(
        hanafi.nawafil.chasht.end.getTime(),
        hanafi.makruh.zawal.start.getTime(),
        `${cityName} Chasht ends at Zawal`
      );

      // Tahajjud = Maghrib + (2/3) * (NextFajr - Maghrib)
      const nextDay = new Date(2026, 3, 16, 12, 0, 0, 0);
      const tomorrow = computeDailySalahSchedule(
        {
          latitude: city.lat,
          longitude: city.lng,
          preset: 'SUNNI_PK_HANAFI',
          madhab: 'hanafi',
          minuteOffsets: DEFAULT_MINUTE_OFFSETS,
        },
        nextDay
      );
      const expectedTahajjud = computeTahajjudStart(hanafi.fard.maghrib, tomorrow.fard.fajr);
      assert.equal(
        hanafi.nawafil.tahajjud.start.getTime(),
        expectedTahajjud.getTime(),
        `${cityName} Tahajjud matches exact last third of Islamic night`
      );
      assert.ok(hanafi.qiblaBearing > 245 && hanafi.qiblaBearing < 275, `${cityName} Qibla bearing valid for PK`);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Offline Pakistan directory contains comprehensive Punjab districts/tehsils and nearest-city reverse lookup works', () => {
  assert.ok(PAKISTAN_CITIES.length >= 130, `Expected >= 130 Pakistan cities, got ${PAKISTAN_CITIES.length}`);
  assert.ok(ALL_OFFLINE_CITIES.length > PAKISTAN_CITIES.length);

  const requiredCities = [
    'Layyah', 'Multan', 'Lahore', 'Rawalpindi', 'Faisalabad', 'Bahawalpur',
    'Gujranwala', 'Sialkot', 'Sargodha', 'Dera Ghazi Khan', 'Muzaffargarh',
    'Jhang', 'Okara', 'Sahiwal', 'Rahim Yar Khan', 'Kasur', 'Sheikhupura',
    'Gujrat', 'Chakwal', 'Attock', 'Mianwali', 'Bhakkar', 'Vehari',
    'Lodhran', 'Khanewal', 'Pakpattan', 'Narowal', 'Mandi Bahauddin',
    'Hafizabad', 'Chiniot', 'Toba Tek Singh', 'Nankana Sahib', 'Khushab',
    'Rajanpur', 'Karachi', 'Hyderabad', 'Peshawar', 'Quetta', 'Islamabad',
    'Muzaffarabad', 'Gilgit',
  ];

  for (const name of requiredCities) {
    const found = PAKISTAN_CITIES.some((c) => c.name === name);
    assert.ok(found, `Required Pakistan city missing: ${name}`);
  }

  // Reverse lookup Layyah GPS coords
  const nearest = findNearestOfflineCity(30.971, 70.941);
  assert.equal(nearest.city.name, 'Layyah');
  assert.ok(nearest.distanceKm < 2);

  const resolved = resolveCoordinatesOffline(30.971, 70.941);
  assert.equal(resolved.pillLabel, 'Layyah, PK');
  assert.equal(resolved.source, 'gps');

  // Alias & prefix search
  const dgResults = searchOfflineCities('DG Khan');
  assert.equal(dgResults[0]?.name, 'Dera Ghazi Khan');
  const layyahResults = searchOfflineCities('layy');
  assert.equal(layyahResults[0]?.name, 'Layyah');
});

test('Per-prayer ±15 min fine-tune offsets shift prayer times and clamp safely', () => {
  const layyah = PAKISTAN_CITIES.find((c) => c.name === 'Layyah')!;
  let state = createInitialSalahState(cityRecordToLocation(layyah, 'manual'));
  const date = new Date(2026, 3, 15, 12, 0, 0, 0);

  const base = computeDailySalahSchedule(toCalculationConfig(state), date);
  state = applyPrayerMinuteOffset(state, 'fajr', 5);
  state = applyPrayerMinuteOffset(state, 'maghrib', -3);
  state = applyPrayerMinuteOffset(state, 'isha', 99); // Must clamp to +15

  assert.equal(state.minuteOffsets.isha, 15);
  const shifted = computeDailySalahSchedule(toCalculationConfig(state), date);

  assert.equal(shifted.fard.fajr.getTime() - base.fard.fajr.getTime(), 5 * 60_000);
  assert.equal(shifted.fard.maghrib.getTime() - base.fard.maghrib.getTime(), -3 * 60_000);
  assert.equal(shifted.fard.isha.getTime() - base.fard.isha.getTime(), 15 * 60_000);
});

test('Master All Namaz Alarms 1-click toggle flips all 5 Fard alarms and schedules strict 5-min-early reminders across 7 days', () => {
  const layyah = PAKISTAN_CITIES.find((c) => c.name === 'Layyah')!;
  let state = createInitialSalahState(cityRecordToLocation(layyah, 'manual'));
  const day0 = computeDailySalahSchedule(toCalculationConfig(state), new Date(2026, 3, 15, 12, 0, 0, 0));
  // Anchor `now` 30 minutes before Day 0 Fajr (valid in every host timezone)
  const now = new Date(day0.fard.fajr.getTime() - 30 * 60_000);

  assert.equal(areAllNamazAlarmsEnabled(state), false);
  assert.equal(buildSevenDayReminderPlan(state, now, 7).length, 0);

  // 1-click toggle ON
  state = applyToggleAllNamazAlarms(state, true);
  assert.equal(areAllNamazAlarmsEnabled(state), true);
  for (const id of FARD_PRAYER_ORDER) {
    assert.equal(state.fardConfigs[id].alarmEnabled, true);
  }

  const plan = buildSevenDayReminderPlan(state, now, 7);
  assert.equal(plan.length, 35, 'Expected 5 Fard x 7 days = 35 reminders');
  for (const item of plan) {
    assert.equal(
      item.exactTimeMs - item.fireAtMs,
      REMINDER_LEAD_MIN * 60_000,
      `Reminder ${item.id} must fire strictly 5 minutes before exact time`
    );
  }

  // 1-click toggle OFF
  state = applyToggleAllNamazAlarms(state, false);
  assert.equal(areAllNamazAlarmsEnabled(state), false);
  assert.equal(buildSevenDayReminderPlan(state, now, 7).length, 0);
});

test('Independent Nawafil (Tahajjud, Ishraq, Chasht) alarm toggles schedule & cancel cleanly 5m early', () => {
  const lahore = PAKISTAN_CITIES.find((c) => c.name === 'Lahore')!;
  const now = new Date(2026, 3, 15, 0, 1, 0, 0);
  let state = createInitialSalahState(cityRecordToLocation(lahore, 'manual'));

  // Enable Chasht and Tahajjud independently
  state = applyToggleNaflAlarm(state, 'chasht', true);
  state = applyToggleNaflAlarm(state, 'tahajjud', true);

  const plan = buildSevenDayReminderPlan(state, now, 7);
  const chashtItems = plan.filter((r) => r.prayerId === 'chasht');
  const tahajjudItems = plan.filter((r) => r.prayerId === 'tahajjud');
  const ishraqItems = plan.filter((r) => r.prayerId === 'ishraq');

  assert.equal(chashtItems.length, 7);
  assert.equal(tahajjudItems.length, 7);
  assert.equal(ishraqItems.length, 0);
  for (const r of [...chashtItems, ...tahajjudItems]) {
    assert.equal(r.exactTimeMs - r.fireAtMs, 5 * 60_000);
  }

  // Cancel Chasht independently
  state = applyToggleNaflAlarm(state, 'chasht', false);
  const afterCancel = buildSevenDayReminderPlan(state, now, 7);
  assert.equal(afterCancel.filter((r) => r.prayerId === 'chasht').length, 0);
  assert.equal(afterCancel.filter((r) => r.prayerId === 'tahajjud').length, 7);
});

test('Editing Jama\'at time updates Auto-Silent ±5m window immediately and merges Azan+Jama\'at overlaps', () => {
  const layyah = PAKISTAN_CITIES.find((c) => c.name === 'Layyah')!;
  const PKT_OFFSET = 300; // UTC+5 Pakistan Standard Time
  const sampleDate = new Date(2026, 3, 15, 12, 0, 0, 0);
  let state = createInitialSalahState(cityRecordToLocation(layyah, 'manual'));
  state = { ...state, masjidAutoSilentEnabled: true };

  // Edit Dhuhr Jama'at to fixed 13:30 PKT with 15 min duration
  state = applyUpdateFardConfig(state, 'dhuhr', {
    jamaatFixedTime: '13:30',
    prayerDurationMin: 15,
    silentMode: 'jamaat_only',
  });

  const schedule = computeDailySalahSchedule(toCalculationConfig(state), sampleDate);
  const dhuhrJamaat = resolveJamaatTime(schedule.fard.dhuhr, state.fardConfigs.dhuhr, PKT_OFFSET);
  assert.equal(formatHHMM(dhuhrJamaat, PKT_OFFSET), '13:30');

  const dayWindows = computeSilentWindowsForDay(schedule, state.fardConfigs, PKT_OFFSET);
  const dhuhrWindow = dayWindows.find((w) => w.prayerId === 'dhuhr');
  assert.ok(dhuhrWindow, 'Dhuhr silent window must exist');

  // Strict ±5 min buffer: 13:25 PKT .. 13:50 PKT
  assert.equal(formatHHMM(new Date(dhuhrWindow.startMs), PKT_OFFSET), '13:25');
  assert.equal(formatHHMM(new Date(dhuhrWindow.endMs), PKT_OFFSET), '13:50');
  assert.equal(
    dhuhrWindow.endMs - dhuhrWindow.startMs,
    (15 + SILENT_BUFFER_MIN * 2) * 60_000
  );

  // Maghrib (+5m Jama'at offset, 10m duration) in azan_and_jamaat mode MUST merge into ONE continuous block
  const maghribOnlyConfigs = {
    ...DEFAULT_FARD_CONFIGS,
    fajr: { ...DEFAULT_FARD_CONFIGS.fajr, autoSilentEnabled: false },
    dhuhr: { ...DEFAULT_FARD_CONFIGS.dhuhr, autoSilentEnabled: false },
    asr: { ...DEFAULT_FARD_CONFIGS.asr, autoSilentEnabled: false },
    isha: { ...DEFAULT_FARD_CONFIGS.isha, autoSilentEnabled: false },
    maghrib: {
      ...DEFAULT_FARD_CONFIGS.maghrib,
      autoSilentEnabled: true,
      jamaatOffsetMin: 5,
      prayerDurationMin: 10,
      silentMode: 'azan_and_jamaat' as const,
    },
  };
  const maghribWindows = computeSilentWindowsForDay(schedule, maghribOnlyConfigs, PKT_OFFSET);
  assert.equal(maghribWindows.length, 1, 'Overlapping Maghrib Azan & Jama\'at windows must merge into 1 continuous block');
  assert.equal(
    maghribWindows[0].startMs,
    schedule.fard.maghrib.getTime() - 5 * 60_000,
    'Merged Maghrib block starts at Azan - 5m'
  );
  assert.equal(
    maghribWindows[0].endMs,
    schedule.fard.maghrib.getTime() + (5 + 10 + 5) * 60_000,
    'Merged Maghrib block ends at Jama\'at + 10m + 5m'
  );

  // 7-day silent plan respects master toggle
  const beforeFajr = new Date(schedule.fard.fajr.getTime() - 30 * 60_000);
  const sevenDaySilent = buildSevenDaySilentPlan(state, beforeFajr, 7);
  assert.equal(sevenDaySilent.length, 35);
  const disabledSilent = buildSevenDaySilentPlan(
    { ...state, masjidAutoSilentEnabled: false },
    beforeFajr,
    7
  );
  assert.equal(disabledSilent.length, 0);
});

test('Prayer progress helper returns valid countdown and 0..1 ratio', () => {
  const karachi = PAKISTAN_CITIES.find((c) => c.name === 'Karachi')!;
  const progress = computePrayerProgress(
    {
      latitude: karachi.lat,
      longitude: karachi.lng,
      preset: 'SUNNI_PK_HANAFI',
      madhab: 'hanafi',
      minuteOffsets: DEFAULT_MINUTE_OFFSETS,
    },
    new Date(2026, 3, 15, 14, 0, 0, 0)
  );
  assert.ok(progress.nextPrayerLabel.length > 0);
  assert.ok(progress.countdownShort.startsWith('in '));
  assert.ok(progress.progressRatio >= 0 && progress.progressRatio <= 1);
});

test('Native Android LawaihSilentPlugin, BroadcastReceiver, MainActivity & Manifest audit', () => {
  const root = process.cwd();
  const pluginSrc = fs.readFileSync(
    path.join(root, 'android/app/src/main/java/com/zainaxes/lawaih/LawaihSilentPlugin.java'),
    'utf8'
  );
  const receiverSrc = fs.readFileSync(
    path.join(root, 'android/app/src/main/java/com/zainaxes/lawaih/LawaihSilentReceiver.java'),
    'utf8'
  );
  const mainActSrc = fs.readFileSync(
    path.join(root, 'android/app/src/main/java/com/zainaxes/lawaih/MainActivity.java'),
    'utf8'
  );
  const manifestSrc = fs.readFileSync(
    path.join(root, 'android/app/src/main/AndroidManifest.xml'),
    'utf8'
  );

  assert.match(pluginSrc, /@CapacitorPlugin\(name\s*=\s*"LawaihSilent"\)/);
  assert.match(pluginSrc, /ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS/);
  assert.match(pluginSrc, /isNotificationPolicyAccessGranted/);
  assert.match(pluginSrc, /scheduleSilentWindows/);
  assert.match(pluginSrc, /cancelAllSilentWindows/);
  assert.match(pluginSrc, /rescheduleAllFromPrefs/);

  assert.match(receiverSrc, /INTERRUPTION_FILTER_NONE/);
  assert.match(receiverSrc, /getCurrentInterruptionFilter/);
  assert.match(receiverSrc, /getRingerMode/);
  assert.match(receiverSrc, /setInterruptionFilter\(savedFilter\)/);
  assert.match(receiverSrc, /setRingerMode\(savedRinger\)/);
  assert.match(receiverSrc, /ACTION_BOOT_COMPLETED/);
  assert.match(receiverSrc, /ACTION_TIMEZONE_CHANGED/);
  assert.match(receiverSrc, /"\/tools\/salah"/);

  assert.match(mainActSrc, /registerPlugin\(LawaihSilentPlugin\.class\)/);
  assert.match(manifestSrc, /android\.permission\.ACCESS_NOTIFICATION_POLICY/);
  assert.match(manifestSrc, /android\.permission\.SCHEDULE_EXACT_ALARM/);
  assert.match(manifestSrc, /android\.permission\.RECEIVE_BOOT_COMPLETED/);
  assert.match(manifestSrc, /LawaihSilentReceiver/);
});
