/**
 * Bundled 100% Offline Pakistan Districts/Tehsils & Global Cities Directory.
 * Zero network calls required for city search or nearest-city reverse lookup.
 */

export interface CityRecord {
  id: string;
  name: string;
  region: string; // Province / State
  country: string;
  countryCode: string;
  lat: number;
  lng: number;
  aliases?: string[];
}

export const PAKISTAN_CITIES: readonly CityRecord[] = [
  // ======================== PUNJAB ========================
  { id: 'pk-layyah', name: 'Layyah', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 30.9693, lng: 70.9428, aliases: ['Leiah'] },
  { id: 'pk-karor-lal-esan', name: 'Karor Lal Esan', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 31.2246, lng: 70.9515, aliases: ['Karor'] },
  { id: 'pk-choubara', name: 'Choubara', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 30.9036, lng: 71.5036, aliases: ['Chaubara'] },
  { id: 'pk-lahore', name: 'Lahore', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 31.5204, lng: 74.3587 },
  { id: 'pk-multan', name: 'Multan', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 30.1575, lng: 71.5249 },
  { id: 'pk-rawalpindi', name: 'Rawalpindi', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 33.5651, lng: 73.0169, aliases: ['Pindi'] },
  { id: 'pk-faisalabad', name: 'Faisalabad', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 31.4504, lng: 73.1350, aliases: ['Lyallpur'] },
  { id: 'pk-bahawalpur', name: 'Bahawalpur', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 29.3956, lng: 71.6836 },
  { id: 'pk-gujranwala', name: 'Gujranwala', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 32.1877, lng: 74.1945 },
  { id: 'pk-sialkot', name: 'Sialkot', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 32.4945, lng: 74.5229 },
  { id: 'pk-sargodha', name: 'Sargodha', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 32.0836, lng: 72.6711 },
  { id: 'pk-dg-khan', name: 'Dera Ghazi Khan', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 30.0489, lng: 70.6455, aliases: ['DG Khan', 'D.G. Khan'] },
  { id: 'pk-taunsa', name: 'Taunsa', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 30.7095, lng: 70.6505, aliases: ['Taunsa Sharif'] },
  { id: 'pk-muzaffargarh', name: 'Muzaffargarh', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 30.0703, lng: 71.1933 },
  { id: 'pk-kot-addu', name: 'Kot Addu', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 30.4691, lng: 70.9670 },
  { id: 'pk-jhang', name: 'Jhang', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 31.2781, lng: 72.3317 },
  { id: 'pk-shorkot', name: 'Shorkot', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 30.8286, lng: 72.0717 },
  { id: 'pk-okara', name: 'Okara', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 30.8081, lng: 73.4458 },
  { id: 'pk-depalpur', name: 'Depalpur', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 30.6700, lng: 73.6533 },
  { id: 'pk-sahiwal', name: 'Sahiwal', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 30.6682, lng: 73.1114 },
  { id: 'pk-chichawatni', name: 'Chichawatni', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 30.5333, lng: 72.6917 },
  { id: 'pk-rahim-yar-khan', name: 'Rahim Yar Khan', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 28.4212, lng: 70.2989, aliases: ['RYK'] },
  { id: 'pk-sadiqabad', name: 'Sadiqabad', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 28.3089, lng: 70.1261 },
  { id: 'pk-khanpur', name: 'Khanpur', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 28.6453, lng: 70.6567 },
  { id: 'pk-kasur', name: 'Kasur', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 31.1179, lng: 74.4408 },
  { id: 'pk-pattoki', name: 'Pattoki', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 31.0214, lng: 73.8528 },
  { id: 'pk-sheikhupura', name: 'Sheikhupura', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 31.7167, lng: 73.9850 },
  { id: 'pk-muridke', name: 'Muridke', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 31.8020, lng: 74.2550 },
  { id: 'pk-gujrat', name: 'Gujrat', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 32.5731, lng: 74.0750 },
  { id: 'pk-kharian', name: 'Kharian', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 32.8110, lng: 73.8650 },
  { id: 'pk-chakwal', name: 'Chakwal', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 32.9328, lng: 72.8630 },
  { id: 'pk-talagang', name: 'Talagang', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 32.9297, lng: 72.4158 },
  { id: 'pk-attock', name: 'Attock', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 33.7660, lng: 72.3609 },
  { id: 'pk-mianwali', name: 'Mianwali', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 32.5839, lng: 71.5370 },
  { id: 'pk-bhakkar', name: 'Bhakkar', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 31.6253, lng: 71.0657 },
  { id: 'pk-vehari', name: 'Vehari', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 30.0445, lng: 72.3556 },
  { id: 'pk-burewala', name: 'Burewala', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 30.1667, lng: 72.6500 },
  { id: 'pk-mailsi', name: 'Mailsi', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 29.8000, lng: 72.1750 },
  { id: 'pk-lodhran', name: 'Lodhran', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 29.5405, lng: 71.6336 },
  { id: 'pk-khanewal', name: 'Khanewal', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 30.3017, lng: 71.9321 },
  { id: 'pk-mian-channu', name: 'Mian Channu', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 30.4394, lng: 72.3544 },
  { id: 'pk-pakpattan', name: 'Pakpattan', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 30.3410, lng: 73.3866 },
  { id: 'pk-arifwala', name: 'Arifwala', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 30.2906, lng: 73.0658 },
  { id: 'pk-narowal', name: 'Narowal', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 32.1020, lng: 74.8730 },
  { id: 'pk-shakargarh', name: 'Shakargarh', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 32.2628, lng: 75.1583 },
  { id: 'pk-mandi-bahauddin', name: 'Mandi Bahauddin', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 32.5861, lng: 73.4917 },
  { id: 'pk-hafizabad', name: 'Hafizabad', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 32.0709, lng: 73.6880 },
  { id: 'pk-chiniot', name: 'Chiniot', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 31.7200, lng: 72.9789 },
  { id: 'pk-toba-tek-singh', name: 'Toba Tek Singh', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 30.9743, lng: 72.4827, aliases: ['TTS'] },
  { id: 'pk-gojra', name: 'Gojra', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 31.1492, lng: 72.6832 },
  { id: 'pk-kamalia', name: 'Kamalia', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 30.7271, lng: 72.6461 },
  { id: 'pk-nankana-sahib', name: 'Nankana Sahib', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 31.4492, lng: 73.7065 },
  { id: 'pk-khushab', name: 'Khushab', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 32.2967, lng: 72.3525 },
  { id: 'pk-jauharabad', name: 'Jauharabad', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 32.2902, lng: 72.2818 },
  { id: 'pk-rajanpur', name: 'Rajanpur', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 29.1041, lng: 70.3297 },
  { id: 'pk-jampur', name: 'Jampur', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 29.6423, lng: 70.5951 },
  { id: 'pk-bahawalnagar', name: 'Bahawalnagar', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 29.9987, lng: 73.2536 },
  { id: 'pk-chishtian', name: 'Chishtian', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 29.7958, lng: 72.8578 },
  { id: 'pk-haroonabad', name: 'Haroonabad', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 29.6100, lng: 73.1361 },
  { id: 'pk-hasilpur', name: 'Hasilpur', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 29.6967, lng: 72.5542 },
  { id: 'pk-ahmedpur-east', name: 'Ahmedpur East', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 29.1431, lng: 71.2598 },
  { id: 'pk-jhelum', name: 'Jhelum', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 32.9425, lng: 73.7257 },
  { id: 'pk-murree', name: 'Murree', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 33.9070, lng: 73.3943 },
  { id: 'pk-taxila', name: 'Taxila', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 33.7463, lng: 72.7874 },
  { id: 'pk-wah-cantt', name: 'Wah Cantt', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 33.7715, lng: 72.7511 },
  { id: 'pk-wazirabad', name: 'Wazirabad', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 32.4432, lng: 74.1200 },
  { id: 'pk-kamoke', name: 'Kamoke', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 31.9765, lng: 74.2220 },
  { id: 'pk-daska', name: 'Daska', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 32.3243, lng: 74.3497 },
  { id: 'pk-bhalwal', name: 'Bhalwal', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 32.2653, lng: 72.8981 },
  { id: 'pk-samundri', name: 'Samundri', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 31.0639, lng: 72.9611 },
  { id: 'pk-jaranwala', name: 'Jaranwala', region: 'Punjab', country: 'Pakistan', countryCode: 'PK', lat: 31.3342, lng: 73.4194 },

  // ======================== ISLAMABAD ========================
  { id: 'pk-islamabad', name: 'Islamabad', region: 'ICT', country: 'Pakistan', countryCode: 'PK', lat: 33.6844, lng: 73.0479, aliases: ['ISB'] },

  // ======================== SINDH ========================
  { id: 'pk-karachi', name: 'Karachi', region: 'Sindh', country: 'Pakistan', countryCode: 'PK', lat: 24.8607, lng: 67.0011, aliases: ['KHI'] },
  { id: 'pk-hyderabad', name: 'Hyderabad', region: 'Sindh', country: 'Pakistan', countryCode: 'PK', lat: 25.3960, lng: 68.3578 },
  { id: 'pk-sukkur', name: 'Sukkur', region: 'Sindh', country: 'Pakistan', countryCode: 'PK', lat: 27.7052, lng: 68.8574 },
  { id: 'pk-larkana', name: 'Larkana', region: 'Sindh', country: 'Pakistan', countryCode: 'PK', lat: 27.5590, lng: 68.2120 },
  { id: 'pk-nawabshah', name: 'Nawabshah', region: 'Sindh', country: 'Pakistan', countryCode: 'PK', lat: 26.2442, lng: 68.4100, aliases: ['Shaheed Benazirabad'] },
  { id: 'pk-mirpur-khas', name: 'Mirpur Khas', region: 'Sindh', country: 'Pakistan', countryCode: 'PK', lat: 25.5276, lng: 69.0159 },
  { id: 'pk-jacobabad', name: 'Jacobabad', region: 'Sindh', country: 'Pakistan', countryCode: 'PK', lat: 28.2819, lng: 68.4376 },
  { id: 'pk-shikarpur', name: 'Shikarpur', region: 'Sindh', country: 'Pakistan', countryCode: 'PK', lat: 27.9556, lng: 68.6382 },
  { id: 'pk-khairpur', name: 'Khairpur', region: 'Sindh', country: 'Pakistan', countryCode: 'PK', lat: 27.5295, lng: 68.7592 },
  { id: 'pk-dadu', name: 'Dadu', region: 'Sindh', country: 'Pakistan', countryCode: 'PK', lat: 26.7329, lng: 67.7763 },
  { id: 'pk-thatta', name: 'Thatta', region: 'Sindh', country: 'Pakistan', countryCode: 'PK', lat: 24.7475, lng: 67.9235 },
  { id: 'pk-badin', name: 'Badin', region: 'Sindh', country: 'Pakistan', countryCode: 'PK', lat: 24.6560, lng: 68.8370 },
  { id: 'pk-sanghar', name: 'Sanghar', region: 'Sindh', country: 'Pakistan', countryCode: 'PK', lat: 26.0466, lng: 68.9481 },
  { id: 'pk-tando-allahyar', name: 'Tando Allahyar', region: 'Sindh', country: 'Pakistan', countryCode: 'PK', lat: 25.4605, lng: 68.7195 },
  { id: 'pk-tando-adam', name: 'Tando Adam', region: 'Sindh', country: 'Pakistan', countryCode: 'PK', lat: 25.7682, lng: 68.6619 },
  { id: 'pk-tando-muhammad-khan', name: 'Tando Muhammad Khan', region: 'Sindh', country: 'Pakistan', countryCode: 'PK', lat: 25.1239, lng: 68.5389 },
  { id: 'pk-umerkot', name: 'Umerkot', region: 'Sindh', country: 'Pakistan', countryCode: 'PK', lat: 25.3616, lng: 69.7362 },
  { id: 'pk-mithi', name: 'Mithi', region: 'Sindh', country: 'Pakistan', countryCode: 'PK', lat: 24.7400, lng: 69.8000, aliases: ['Tharparkar'] },
  { id: 'pk-ghotki', name: 'Ghotki', region: 'Sindh', country: 'Pakistan', countryCode: 'PK', lat: 28.0060, lng: 69.3161 },
  { id: 'pk-kashmore', name: 'Kashmore', region: 'Sindh', country: 'Pakistan', countryCode: 'PK', lat: 28.4326, lng: 69.5836 },
  { id: 'pk-kandhkot', name: 'Kandhkot', region: 'Sindh', country: 'Pakistan', countryCode: 'PK', lat: 28.2457, lng: 69.1797 },
  { id: 'pk-qambar', name: 'Qambar', region: 'Sindh', country: 'Pakistan', countryCode: 'PK', lat: 27.5875, lng: 68.0007, aliases: ['Shahdadkot'] },
  { id: 'pk-jamshoro', name: 'Jamshoro', region: 'Sindh', country: 'Pakistan', countryCode: 'PK', lat: 25.4361, lng: 68.2802 },
  { id: 'pk-matiari', name: 'Matiari', region: 'Sindh', country: 'Pakistan', countryCode: 'PK', lat: 25.5971, lng: 68.4467 },
  { id: 'pk-naushahro-feroze', name: 'Naushahro Feroze', region: 'Sindh', country: 'Pakistan', countryCode: 'PK', lat: 26.8401, lng: 68.1227 },
  { id: 'pk-sujawal', name: 'Sujawal', region: 'Sindh', country: 'Pakistan', countryCode: 'PK', lat: 24.6064, lng: 68.0719 },
  { id: 'pk-kotri', name: 'Kotri', region: 'Sindh', country: 'Pakistan', countryCode: 'PK', lat: 25.3657, lng: 68.3083 },

  // ======================== KHYBER PAKHTUNKHWA ========================
  { id: 'pk-peshawar', name: 'Peshawar', region: 'KPK', country: 'Pakistan', countryCode: 'PK', lat: 34.0151, lng: 71.5249 },
  { id: 'pk-mardan', name: 'Mardan', region: 'KPK', country: 'Pakistan', countryCode: 'PK', lat: 34.1986, lng: 72.0404 },
  { id: 'pk-abbottabad', name: 'Abbottabad', region: 'KPK', country: 'Pakistan', countryCode: 'PK', lat: 34.1688, lng: 73.2215 },
  { id: 'pk-mingora', name: 'Mingora', region: 'KPK', country: 'Pakistan', countryCode: 'PK', lat: 34.7717, lng: 72.3602, aliases: ['Swat'] },
  { id: 'pk-kohat', name: 'Kohat', region: 'KPK', country: 'Pakistan', countryCode: 'PK', lat: 33.5889, lng: 71.4429 },
  { id: 'pk-bannu', name: 'Bannu', region: 'KPK', country: 'Pakistan', countryCode: 'PK', lat: 32.9889, lng: 70.6056 },
  { id: 'pk-di-khan', name: 'Dera Ismail Khan', region: 'KPK', country: 'Pakistan', countryCode: 'PK', lat: 31.8326, lng: 70.9024, aliases: ['DI Khan', 'D.I. Khan'] },
  { id: 'pk-swabi', name: 'Swabi', region: 'KPK', country: 'Pakistan', countryCode: 'PK', lat: 34.1202, lng: 72.4698 },
  { id: 'pk-charsadda', name: 'Charsadda', region: 'KPK', country: 'Pakistan', countryCode: 'PK', lat: 34.1494, lng: 71.7428 },
  { id: 'pk-nowshera', name: 'Nowshera', region: 'KPK', country: 'Pakistan', countryCode: 'PK', lat: 34.0158, lng: 71.9747 },
  { id: 'pk-mansehra', name: 'Mansehra', region: 'KPK', country: 'Pakistan', countryCode: 'PK', lat: 34.3313, lng: 73.1980 },
  { id: 'pk-haripur', name: 'Haripur', region: 'KPK', country: 'Pakistan', countryCode: 'PK', lat: 33.9946, lng: 72.9106 },
  { id: 'pk-karak', name: 'Karak', region: 'KPK', country: 'Pakistan', countryCode: 'PK', lat: 33.1163, lng: 71.0935 },
  { id: 'pk-lakki-marwat', name: 'Lakki Marwat', region: 'KPK', country: 'Pakistan', countryCode: 'PK', lat: 32.6079, lng: 70.9114 },
  { id: 'pk-tank', name: 'Tank', region: 'KPK', country: 'Pakistan', countryCode: 'PK', lat: 32.2170, lng: 70.3832 },
  { id: 'pk-chitral', name: 'Chitral', region: 'KPK', country: 'Pakistan', countryCode: 'PK', lat: 35.8518, lng: 71.7864 },
  { id: 'pk-timergara', name: 'Timergara', region: 'KPK', country: 'Pakistan', countryCode: 'PK', lat: 34.8266, lng: 71.8442, aliases: ['Lower Dir', 'Dir'] },
  { id: 'pk-upper-dir', name: 'Dir', region: 'KPK', country: 'Pakistan', countryCode: 'PK', lat: 35.2074, lng: 71.8768, aliases: ['Upper Dir'] },
  { id: 'pk-battagram', name: 'Battagram', region: 'KPK', country: 'Pakistan', countryCode: 'PK', lat: 34.6772, lng: 73.0233 },
  { id: 'pk-buner', name: 'Daggar', region: 'KPK', country: 'Pakistan', countryCode: 'PK', lat: 34.5111, lng: 72.4844, aliases: ['Buner'] },
  { id: 'pk-hangu', name: 'Hangu', region: 'KPK', country: 'Pakistan', countryCode: 'PK', lat: 33.5319, lng: 71.0595 },
  { id: 'pk-parachinar', name: 'Parachinar', region: 'KPK', country: 'Pakistan', countryCode: 'PK', lat: 33.8992, lng: 70.1008, aliases: ['Kurram'] },
  { id: 'pk-malakand', name: 'Batkhela', region: 'KPK', country: 'Pakistan', countryCode: 'PK', lat: 34.6178, lng: 71.9725, aliases: ['Malakand'] },
  { id: 'pk-miranshah', name: 'Miranshah', region: 'KPK', country: 'Pakistan', countryCode: 'PK', lat: 33.0006, lng: 70.0712, aliases: ['North Waziristan'] },
  { id: 'pk-wana', name: 'Wana', region: 'KPK', country: 'Pakistan', countryCode: 'PK', lat: 32.3069, lng: 69.5917, aliases: ['South Waziristan'] },
  { id: 'pk-khar-bajaur', name: 'Khar', region: 'KPK', country: 'Pakistan', countryCode: 'PK', lat: 34.7429, lng: 71.5206, aliases: ['Bajaur'] },
  { id: 'pk-landi-kotal', name: 'Landi Kotal', region: 'KPK', country: 'Pakistan', countryCode: 'PK', lat: 34.1011, lng: 71.1456, aliases: ['Khyber'] },

  // ======================== BALOCHISTAN ========================
  { id: 'pk-quetta', name: 'Quetta', region: 'Balochistan', country: 'Pakistan', countryCode: 'PK', lat: 30.1798, lng: 66.9750 },
  { id: 'pk-turbat', name: 'Turbat', region: 'Balochistan', country: 'Pakistan', countryCode: 'PK', lat: 26.0031, lng: 63.0440, aliases: ['Kech'] },
  { id: 'pk-khuzdar', name: 'Khuzdar', region: 'Balochistan', country: 'Pakistan', countryCode: 'PK', lat: 27.8000, lng: 66.6167 },
  { id: 'pk-hub', name: 'Hub', region: 'Balochistan', country: 'Pakistan', countryCode: 'PK', lat: 25.0245, lng: 66.8939 },
  { id: 'pk-chaman', name: 'Chaman', region: 'Balochistan', country: 'Pakistan', countryCode: 'PK', lat: 30.9210, lng: 66.4597 },
  { id: 'pk-gwadar', name: 'Gwadar', region: 'Balochistan', country: 'Pakistan', countryCode: 'PK', lat: 25.1216, lng: 62.3254 },
  { id: 'pk-sibi', name: 'Sibi', region: 'Balochistan', country: 'Pakistan', countryCode: 'PK', lat: 29.5430, lng: 67.8773 },
  { id: 'pk-zhob', name: 'Zhob', region: 'Balochistan', country: 'Pakistan', countryCode: 'PK', lat: 31.3417, lng: 69.4486 },
  { id: 'pk-loralai', name: 'Loralai', region: 'Balochistan', country: 'Pakistan', countryCode: 'PK', lat: 30.3705, lng: 68.5980 },
  { id: 'pk-dera-murad-jamali', name: 'Dera Murad Jamali', region: 'Balochistan', country: 'Pakistan', countryCode: 'PK', lat: 28.5466, lng: 68.2231, aliases: ['Nasirabad'] },
  { id: 'pk-dera-allah-yar', name: 'Dera Allah Yar', region: 'Balochistan', country: 'Pakistan', countryCode: 'PK', lat: 28.3735, lng: 68.3508, aliases: ['Jaffarabad'] },
  { id: 'pk-kalat', name: 'Kalat', region: 'Balochistan', country: 'Pakistan', countryCode: 'PK', lat: 29.0266, lng: 66.5936 },
  { id: 'pk-mastung', name: 'Mastung', region: 'Balochistan', country: 'Pakistan', countryCode: 'PK', lat: 29.7997, lng: 66.8455 },
  { id: 'pk-nushki', name: 'Nushki', region: 'Balochistan', country: 'Pakistan', countryCode: 'PK', lat: 29.5522, lng: 66.0229 },
  { id: 'pk-panjgur', name: 'Panjgur', region: 'Balochistan', country: 'Pakistan', countryCode: 'PK', lat: 26.9719, lng: 64.0946 },
  { id: 'pk-pasni', name: 'Pasni', region: 'Balochistan', country: 'Pakistan', countryCode: 'PK', lat: 25.2631, lng: 63.4710 },
  { id: 'pk-uthal', name: 'Uthal', region: 'Balochistan', country: 'Pakistan', countryCode: 'PK', lat: 25.8072, lng: 66.6219, aliases: ['Lasbela'] },
  { id: 'pk-ziarat', name: 'Ziarat', region: 'Balochistan', country: 'Pakistan', countryCode: 'PK', lat: 30.3824, lng: 67.7256 },
  { id: 'pk-pishin', name: 'Pishin', region: 'Balochistan', country: 'Pakistan', countryCode: 'PK', lat: 30.5818, lng: 66.9941 },
  { id: 'pk-dalbandin', name: 'Dalbandin', region: 'Balochistan', country: 'Pakistan', countryCode: 'PK', lat: 28.8885, lng: 64.4062, aliases: ['Chagai'] },
  { id: 'pk-kharan', name: 'Kharan', region: 'Balochistan', country: 'Pakistan', countryCode: 'PK', lat: 28.5846, lng: 65.4150 },
  { id: 'pk-dera-bugti', name: 'Dera Bugti', region: 'Balochistan', country: 'Pakistan', countryCode: 'PK', lat: 29.0362, lng: 69.1585 },
  { id: 'pk-kohlu', name: 'Kohlu', region: 'Balochistan', country: 'Pakistan', countryCode: 'PK', lat: 29.8965, lng: 69.2532 },

  // ======================== AJK ========================
  { id: 'pk-muzaffarabad', name: 'Muzaffarabad', region: 'AJK', country: 'Pakistan', countryCode: 'PK', lat: 34.3700, lng: 73.4711 },
  { id: 'pk-mirpur-ajk', name: 'Mirpur', region: 'AJK', country: 'Pakistan', countryCode: 'PK', lat: 33.1484, lng: 73.7518 },
  { id: 'pk-rawalakot', name: 'Rawalakot', region: 'AJK', country: 'Pakistan', countryCode: 'PK', lat: 33.8578, lng: 73.7604 },
  { id: 'pk-kotli', name: 'Kotli', region: 'AJK', country: 'Pakistan', countryCode: 'PK', lat: 33.5184, lng: 73.9022 },
  { id: 'pk-bagh', name: 'Bagh', region: 'AJK', country: 'Pakistan', countryCode: 'PK', lat: 33.9803, lng: 73.7747 },
  { id: 'pk-bhimber', name: 'Bhimber', region: 'AJK', country: 'Pakistan', countryCode: 'PK', lat: 32.9746, lng: 74.0785 },
  { id: 'pk-athmuqam', name: 'Athmuqam', region: 'AJK', country: 'Pakistan', countryCode: 'PK', lat: 34.5880, lng: 73.9096, aliases: ['Neelum'] },

  // ======================== GILGIT-BALTISTAN ========================
  { id: 'pk-gilgit', name: 'Gilgit', region: 'Gilgit-Baltistan', country: 'Pakistan', countryCode: 'PK', lat: 35.9208, lng: 74.3080 },
  { id: 'pk-skardu', name: 'Skardu', region: 'Gilgit-Baltistan', country: 'Pakistan', countryCode: 'PK', lat: 35.2971, lng: 75.6333 },
  { id: 'pk-chilas', name: 'Chilas', region: 'Gilgit-Baltistan', country: 'Pakistan', countryCode: 'PK', lat: 35.4206, lng: 74.0967, aliases: ['Diamer'] },
  { id: 'pk-hunza', name: 'Hunza', region: 'Gilgit-Baltistan', country: 'Pakistan', countryCode: 'PK', lat: 36.3167, lng: 74.6500, aliases: ['Karimabad'] },
  { id: 'pk-astore', name: 'Astore', region: 'Gilgit-Baltistan', country: 'Pakistan', countryCode: 'PK', lat: 35.3667, lng: 74.8500 },
  { id: 'pk-khaplu', name: 'Khaplu', region: 'Gilgit-Baltistan', country: 'Pakistan', countryCode: 'PK', lat: 35.1611, lng: 76.3372, aliases: ['Ghanche'] },
  { id: 'pk-gahkuch', name: 'Gahkuch', region: 'Gilgit-Baltistan', country: 'Pakistan', countryCode: 'PK', lat: 36.1768, lng: 73.7638, aliases: ['Ghizer'] },
];

export const INTERNATIONAL_CITIES: readonly CityRecord[] = [
  { id: 'sa-makkah', name: 'Makkah', region: 'Makkah', country: 'Saudi Arabia', countryCode: 'SA', lat: 21.4225, lng: 39.8262, aliases: ['Mecca'] },
  { id: 'sa-madinah', name: 'Madinah', region: 'Madinah', country: 'Saudi Arabia', countryCode: 'SA', lat: 24.4672, lng: 39.6111, aliases: ['Medina'] },
  { id: 'sa-riyadh', name: 'Riyadh', region: 'Riyadh', country: 'Saudi Arabia', countryCode: 'SA', lat: 24.7136, lng: 46.6753 },
  { id: 'sa-jeddah', name: 'Jeddah', region: 'Makkah', country: 'Saudi Arabia', countryCode: 'SA', lat: 21.4858, lng: 39.1925 },
  { id: 'sa-dammam', name: 'Dammam', region: 'Eastern', country: 'Saudi Arabia', countryCode: 'SA', lat: 26.4207, lng: 50.0888 },
  { id: 'ae-dubai', name: 'Dubai', region: 'Dubai', country: 'UAE', countryCode: 'AE', lat: 25.2048, lng: 55.2708 },
  { id: 'ae-abu-dhabi', name: 'Abu Dhabi', region: 'Abu Dhabi', country: 'UAE', countryCode: 'AE', lat: 24.4539, lng: 54.3773 },
  { id: 'ae-sharjah', name: 'Sharjah', region: 'Sharjah', country: 'UAE', countryCode: 'AE', lat: 25.3463, lng: 55.4209 },
  { id: 'qa-doha', name: 'Doha', region: 'Doha', country: 'Qatar', countryCode: 'QA', lat: 25.2854, lng: 51.5310 },
  { id: 'kw-kuwait', name: 'Kuwait City', region: 'Al Asimah', country: 'Kuwait', countryCode: 'KW', lat: 29.3759, lng: 47.9774 },
  { id: 'om-muscat', name: 'Muscat', region: 'Muscat', country: 'Oman', countryCode: 'OM', lat: 23.5880, lng: 58.3829 },
  { id: 'bh-manama', name: 'Manama', region: 'Capital', country: 'Bahrain', countryCode: 'BH', lat: 26.2285, lng: 50.5860 },
  { id: 'jo-amman', name: 'Amman', region: 'Amman', country: 'Jordan', countryCode: 'JO', lat: 31.9454, lng: 35.9284 },
  { id: 'tr-istanbul', name: 'Istanbul', region: 'Marmara', country: 'Turkey', countryCode: 'TR', lat: 41.0082, lng: 28.9784 },
  { id: 'tr-ankara', name: 'Ankara', region: 'Central Anatolia', country: 'Turkey', countryCode: 'TR', lat: 39.9334, lng: 32.8597 },
  { id: 'eg-cairo', name: 'Cairo', region: 'Cairo', country: 'Egypt', countryCode: 'EG', lat: 30.0444, lng: 31.2357 },
  { id: 'gb-london', name: 'London', region: 'England', country: 'UK', countryCode: 'GB', lat: 51.5072, lng: -0.1276 },
  { id: 'gb-birmingham', name: 'Birmingham', region: 'England', country: 'UK', countryCode: 'GB', lat: 52.4862, lng: -1.8904 },
  { id: 'gb-manchester', name: 'Manchester', region: 'England', country: 'UK', countryCode: 'GB', lat: 53.4808, lng: -2.2426 },
  { id: 'gb-bradford', name: 'Bradford', region: 'England', country: 'UK', countryCode: 'GB', lat: 53.7960, lng: -1.7594 },
  { id: 'gb-glasgow', name: 'Glasgow', region: 'Scotland', country: 'UK', countryCode: 'GB', lat: 55.8642, lng: -4.2518 },
  { id: 'us-new-york', name: 'New York', region: 'NY', country: 'USA', countryCode: 'US', lat: 40.7128, lng: -74.0060 },
  { id: 'us-chicago', name: 'Chicago', region: 'IL', country: 'USA', countryCode: 'US', lat: 41.8781, lng: -87.6298 },
  { id: 'us-houston', name: 'Houston', region: 'TX', country: 'USA', countryCode: 'US', lat: 29.7604, lng: -95.3698 },
  { id: 'us-dallas', name: 'Dallas', region: 'TX', country: 'USA', countryCode: 'US', lat: 32.7767, lng: -96.7970 },
  { id: 'us-los-angeles', name: 'Los Angeles', region: 'CA', country: 'USA', countryCode: 'US', lat: 34.0522, lng: -118.2437 },
  { id: 'us-dearborn', name: 'Dearborn', region: 'MI', country: 'USA', countryCode: 'US', lat: 42.3223, lng: -83.1763 },
  { id: 'ca-toronto', name: 'Toronto', region: 'ON', country: 'Canada', countryCode: 'CA', lat: 43.6532, lng: -79.3832 },
  { id: 'ca-mississauga', name: 'Mississauga', region: 'ON', country: 'Canada', countryCode: 'CA', lat: 43.5890, lng: -79.6441 },
  { id: 'ca-vancouver', name: 'Vancouver', region: 'BC', country: 'Canada', countryCode: 'CA', lat: 49.2827, lng: -123.1207 },
  { id: 'my-kuala-lumpur', name: 'Kuala Lumpur', region: 'KL', country: 'Malaysia', countryCode: 'MY', lat: 3.1390, lng: 101.6869 },
  { id: 'id-jakarta', name: 'Jakarta', region: 'DKI Jakarta', country: 'Indonesia', countryCode: 'ID', lat: -6.2088, lng: 106.8456 },
  { id: 'sg-singapore', name: 'Singapore', region: 'Singapore', country: 'Singapore', countryCode: 'SG', lat: 1.3521, lng: 103.8198 },
  { id: 'bd-dhaka', name: 'Dhaka', region: 'Dhaka', country: 'Bangladesh', countryCode: 'BD', lat: 23.8103, lng: 90.4125 },
  { id: 'in-delhi', name: 'New Delhi', region: 'Delhi', country: 'India', countryCode: 'IN', lat: 28.6139, lng: 77.2090 },
  { id: 'in-mumbai', name: 'Mumbai', region: 'Maharashtra', country: 'India', countryCode: 'IN', lat: 19.0760, lng: 72.8777 },
  { id: 'in-lucknow', name: 'Lucknow', region: 'Uttar Pradesh', country: 'India', countryCode: 'IN', lat: 26.8467, lng: 80.9462 },
  { id: 'au-sydney', name: 'Sydney', region: 'NSW', country: 'Australia', countryCode: 'AU', lat: -33.8688, lng: 151.2093 },
  { id: 'au-melbourne', name: 'Melbourne', region: 'VIC', country: 'Australia', countryCode: 'AU', lat: -37.8136, lng: 144.9631 },
  { id: 'fr-paris', name: 'Paris', region: 'Ile-de-France', country: 'France', countryCode: 'FR', lat: 48.8566, lng: 2.3522 },
  { id: 'de-berlin', name: 'Berlin', region: 'Berlin', country: 'Germany', countryCode: 'DE', lat: 52.5200, lng: 13.4050 },
  { id: 'za-johannesburg', name: 'Johannesburg', region: 'Gauteng', country: 'South Africa', countryCode: 'ZA', lat: -26.2041, lng: 28.0473 },
];

export const ALL_OFFLINE_CITIES: readonly CityRecord[] = [
  ...PAKISTAN_CITIES,
  ...INTERNATIONAL_CITIES,
];

export const DEFAULT_PAKISTAN_CITY: CityRecord = PAKISTAN_CITIES[0]; // Layyah, Punjab, PK

/** Haversine distance in kilometers between two WGS-84 coordinates. */
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Pure offline reverse-lookup from GPS coordinates to nearest bundled city.
 * Returns the nearest city record and its distance in km.
 */
export function findNearestOfflineCity(
  lat: number,
  lng: number
): { city: CityRecord; distanceKm: number } {
  let best = ALL_OFFLINE_CITIES[0];
  let bestDist = Infinity;
  for (const city of ALL_OFFLINE_CITIES) {
    const d = haversineKm(lat, lng, city.lat, city.lng);
    if (d < bestDist) {
      bestDist = d;
      best = city;
    }
  }
  return { city: best, distanceKm: bestDist };
}

/** Format compact city pill label e.g. "Layyah, PK" or "London, GB". */
export function formatCityPillLabel(city: Pick<CityRecord, 'name' | 'countryCode'>): string {
  return `${city.name}, ${city.countryCode}`;
}

/**
 * Instant 100% offline city search across Pakistan districts/tehsils and global cities.
 * Ranks exact & prefix matches first, then Pakistan cities ahead of distant matches.
 */
export function searchOfflineCities(query: string, limit = 24): CityRecord[] {
  const q = query.trim().toLowerCase();
  if (!q) {
    // Featured Pakistan cities first for quick selection
    const featuredIds = [
      'pk-layyah',
      'pk-lahore',
      'pk-karachi',
      'pk-islamabad',
      'pk-multan',
      'pk-rawalpindi',
      'pk-faisalabad',
      'pk-peshawar',
      'pk-quetta',
      'pk-bahawalpur',
      'pk-gujranwala',
      'pk-sialkot',
      'pk-sargodha',
      'pk-dg-khan',
      'pk-muzaffargarh',
      'sa-makkah',
      'sa-madinah',
      'gb-london',
    ];
    const byId = new Map(ALL_OFFLINE_CITIES.map((c) => [c.id, c]));
    return featuredIds
      .map((id) => byId.get(id))
      .filter((c): c is CityRecord => Boolean(c))
      .slice(0, limit);
  }

  const scored: Array<{ city: CityRecord; score: number }> = [];
  for (const city of ALL_OFFLINE_CITIES) {
    const nameL = city.name.toLowerCase();
    const regionL = city.region.toLowerCase();
    const countryL = city.country.toLowerCase();
    const aliasMatch = city.aliases?.some((a) => a.toLowerCase().includes(q)) ?? false;

    let score = 0;
    if (nameL === q) score = 100;
    else if (nameL.startsWith(q)) score = 80;
    else if (nameL.includes(q)) score = 60;
    else if (aliasMatch) score = 55;
    else if (regionL.startsWith(q)) score = 40;
    else if (regionL.includes(q)) score = 30;
    else if (countryL.startsWith(q) || countryL.includes(q)) score = 20;

    if (score > 0) {
      if (city.countryCode === 'PK') score += 5;
      scored.push({ city, score });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.city.name.localeCompare(b.city.name));
  return scored.slice(0, limit).map((s) => s.city);
}
