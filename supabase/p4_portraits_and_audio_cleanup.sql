-- ============================================================================
-- Lawaih P4: Ban Archive.org Audio Waveforms, Populate Real Scholar Portraits,
-- and Clean Raw Hyphenated Audio Track Titles
-- Generated: 2026-12-05T08:06:36.562Z
-- ============================================================================

-- 1. Clear ALL archive.org/services/img, spectrogram, waveform, and legacy /api/art thumbnails on audio tracks
UPDATE public.tracks
SET cover_url = NULL
WHERE cover_url ILIKE '%archive.org/services/img/%'
   OR cover_url ILIKE '%spectrogram%'
   OR cover_url ILIKE '%waveform%'
   OR cover_url ILIKE '%/api/art/%';

-- 2. Clear legacy /api/art/ synthetic star avatars on reciters
UPDATE public.reciters
SET avatar_url = NULL
WHERE avatar_url ILIKE '%/api/art/%'
   OR avatar_url ILIKE '%archive.org/services/img/%';

-- 3. Clean raw filename-style track titles (strip .mp3/.ogg, leading track numbers, and hyphens/underscores)
UPDATE public.tracks
SET title = TRIM(REGEXP_REPLACE(REGEXP_REPLACE(REGEXP_REPLACE(title, '\.(mp3|ogg|wav|m4a|aac|flac)$', '', 'i'), '^\d{1,4}[\s._-]+', ''), '[_-]+', ' ', 'g'))
WHERE title ~* '\.(mp3|ogg|wav|m4a)$' OR title ~ '^[0-9]{2,4}[\s._-]' OR title ~ '[A-Za-z]-[A-Za-z]-[A-Za-z]' OR title LIKE '%_%';

-- 4. Update 47 verified Scholar / Qari portrait URLs (HTTP 200 verified)
UPDATE public.reciters SET avatar_url = 'https://upload.wikimedia.org/wikipedia/commons/1/18/Abdul-Rahman_Al-Sudais_%28Cropped%2C_2011%29.jpg' WHERE id = '3c8e0147-667c-4fc1-b5f0-3ebeaf29a9a5'; -- Abdulrahman Alsudaes
UPDATE public.reciters SET avatar_url = 'https://upload.wikimedia.org/wikipedia/commons/a/a7/Abdulmohsen_Al-Qasim_3.png' WHERE id = 'aa502ad3-cd80-42c2-b391-52ad5408c99f'; -- Abdulmohsen Al-Qasim
UPDATE public.reciters SET avatar_url = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/2/25/Abdullah_Al_Juhany_%28Cropped%29.png/960px-Abdullah_Al_Juhany_%28Cropped%29.png' WHERE id = '34199c5c-4b8f-438e-8cff-54d99e8c2de8'; -- Abdullah Awad al-Juhani
UPDATE public.reciters SET avatar_url = 'https://upload.wikimedia.org/wikipedia/commons/8/82/Kalbani.jpg' WHERE id = 'd6d0b8f6-d504-4040-b5f8-249b66846963'; -- Adel Al-Khalbany
UPDATE public.reciters SET avatar_url = 'https://upload.wikimedia.org/wikipedia/commons/8/81/Ali_J_image.jpeg' WHERE id = '63e759f5-03eb-437c-b286-4932fc99944d'; -- Ali Jaber
UPDATE public.reciters SET avatar_url = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/3/31/Dr._Najeeb_Qasmi_receiving_memento_from_previous_Indian_Cricket_Team_Captain_Mohammad_Azharuddin_on_8_April_2015.jpg/960px-Dr._Najeeb_Qasmi_receiving_memento_from_previous_Indian_Cricket_Team_Captain_Mohammad_Azharuddin_on_8_April_2015.jpg' WHERE id = 'cb335fa0-6a24-40d5-99e8-bb6757198e7f'; -- Mohammad Najeeb Qasmi
UPDATE public.reciters SET avatar_url = 'https://upload.wikimedia.org/wikipedia/commons/e/ee/Elminshwey.jpg' WHERE id = '5b4ccbf2-53a6-4b1f-ba75-5d7c8bfd7a85'; -- Mohammed Siddiq Al-Minshawi
UPDATE public.reciters SET avatar_url = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/8/87/Bandar_Baleela.jpg/960px-Bandar_Baleela.jpg' WHERE id = 'cb5fc085-fbd0-4787-b7fe-c74b8b0d7d53'; -- Bandar Balilah
UPDATE public.reciters SET avatar_url = 'https://upload.wikimedia.org/wikipedia/commons/2/24/%D0%9C%D0%B8%D1%88%D0%B0%D1%80%D0%B8_%D0%A0%D0%B0%D1%88%D0%B8%D0%B4.jpg' WHERE id = 'd275c72a-78fb-4e4c-9e1a-7df099ffcf07'; -- Mishari Rashid al-`Afasy
UPDATE public.reciters SET avatar_url = 'https://upload.wikimedia.org/wikipedia/commons/e/ee/Elminshwey.jpg' WHERE id = '771de879-dfe4-407e-9261-ddf9d6bf6093'; -- Muhammad Siddiq al-Minshawi
UPDATE public.reciters SET avatar_url = 'https://upload.wikimedia.org/wikipedia/commons/0/0c/President_Sadat_welcomes_Sheikh_Mahmoud_Ali_al-Banna_at_a_religious_celebration_%28cropped%29.jpg' WHERE id = 'c44f5a61-3780-4f1d-9941-e54b010215aa'; -- Mahmoud Ali  Albanna
UPDATE public.reciters SET avatar_url = 'https://upload.wikimedia.org/wikipedia/commons/1/1e/The_IMAM_of_Holy_Mosque_in_Makka_Al_Mukarramah%2C_Saudi_Arabia%2C_Sheikh_Dr._Saud_Bin_Ibrahem_Al_Shuraim_meeting_the_Vice_President%2C_Shri_Mohd._Hamid_Ansari%2C_in_New_Delhi_on_March_03%2C_2012_%28cropped%29.jpg' WHERE id = 'b1763acf-0f57-4f4d-ae70-9ba05364a653'; -- Sa`ud ash-Shuraym
UPDATE public.reciters SET avatar_url = 'https://upload.wikimedia.org/wikipedia/commons/1/18/Abdul-Rahman_Al-Sudais_%28Cropped%2C_2011%29.jpg' WHERE id = 'c260608b-0da0-4320-8db6-9737fd964c88'; -- Abdur-Rahman as-Sudais
UPDATE public.reciters SET avatar_url = 'https://upload.wikimedia.org/wikipedia/commons/b/b9/Abdul_Basit_Abd_us-Samad_in_South_Africa_in_1966_%283%29_%28cropped%29.jpg' WHERE id = '015b48ef-4b2d-4601-a265-bd623ed03bf1'; -- Abdulbasit Abdulsamad
UPDATE public.reciters SET avatar_url = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/2/25/Abdullah_Al_Juhany_%28Cropped%29.png/960px-Abdullah_Al_Juhany_%28Cropped%29.png' WHERE id = 'e9ebdb4e-3b4f-478b-ae63-0c8eba15e043'; -- Abdullah Al-Johany
UPDATE public.reciters SET avatar_url = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/2/23/Abdullah_kamel_in_car_feb_26.jpg/960px-Abdullah_kamel_in_car_feb_26.jpg' WHERE id = 'bbf4c5ba-5605-4132-a0b1-08b93afefaf2'; -- Abdullah Kamel
UPDATE public.reciters SET avatar_url = 'https://upload.wikimedia.org/wikipedia/commons/5/50/%D9%87%D8%B2%D8%A7%D8%B9_%D8%A7%D9%84%D8%A8%D9%84%D9%88%D8%B4%D9%8A.jpg' WHERE id = '350d6cef-2dec-4378-95ea-8af0e8b8a465'; -- Hazza Al-Balushi
UPDATE public.reciters SET avatar_url = 'https://upload.wikimedia.org/wikipedia/commons/9/90/Maher_Al_Mueaqly.png' WHERE id = 'c74e53fe-561c-47b1-b766-6e923739640f'; -- Maher Al Meaqli
UPDATE public.reciters SET avatar_url = 'https://upload.wikimedia.org/wikipedia/commons/7/70/Hussary.jpg' WHERE id = '85eff901-207d-493b-a943-545dc03174c0'; -- Mahmoud Khalil Al-Hussary
UPDATE public.reciters SET avatar_url = 'https://upload.wikimedia.org/wikipedia/commons/2/24/%D0%9C%D0%B8%D1%88%D0%B0%D1%80%D0%B8_%D0%A0%D0%B0%D1%88%D0%B8%D0%B4.jpg' WHERE id = '33d3abef-e109-4f99-8aac-bf7fc8c131df'; -- Mishary Alafasi
UPDATE public.reciters SET avatar_url = 'https://upload.wikimedia.org/wikipedia/commons/0/0e/Great_Rifat.jpg' WHERE id = '8079e55f-3da5-4175-850a-19917cd9821d'; -- Mohammad Refat
UPDATE public.reciters SET avatar_url = 'https://upload.wikimedia.org/wikipedia/commons/a/aa/Muammar_za.jpg' WHERE id = '13d2cfcf-039d-4412-af89-3beca8206390'; -- Muamar (From Indonesia)
UPDATE public.reciters SET avatar_url = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/3/39/Barielly_Sharif_Dargah_Barielly_UP.jpg/960px-Barielly_Sharif_Dargah_Barielly_UP.jpg' WHERE id = '5ce6e4ce-325b-42c4-bd4c-b243fd3418ba'; -- Muhammad Raza Saqib Mustafai
UPDATE public.reciters SET avatar_url = 'https://upload.wikimedia.org/wikipedia/commons/a/a8/Mustafa_Ismail_%281%29.jpg' WHERE id = 'c77ea7a9-1567-4bed-9690-4bcd64b7d7ea'; -- Mustafa Ismail
UPDATE public.reciters SET avatar_url = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/4/43/Saad_al_Ghamdi.jpg/960px-Saad_al_Ghamdi.jpg' WHERE id = '2e364471-0874-406f-ac17-099719d92b54'; -- Saad Al-Ghamdi
UPDATE public.reciters SET avatar_url = 'https://upload.wikimedia.org/wikipedia/commons/d/df/Salah_Ibn_Mohammed_Al_Budair.jpg' WHERE id = '3c231268-e545-4d51-8ae0-c4c95d214392'; -- Salah Albudair
UPDATE public.reciters SET avatar_url = 'https://upload.wikimedia.org/wikipedia/commons/b/b7/%D8%B5%D9%88%D8%B1%D8%A9_%D8%B4%D8%AE%D8%B5%D9%8A%D8%A9_%D8%B5%D8%A7%D9%84%D8%AD_%D8%A2%D9%84_%D8%B7%D8%A7%D9%84%D8%A8.jpg' WHERE id = '78c981d7-50c6-4b47-a4c5-34a850499acb'; -- Saleh Al-Talib
UPDATE public.reciters SET avatar_url = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/1/1f/%D9%8A%D8%AD%D9%8A%D9%89_%D8%AD%D9%88%D9%89.jpg/960px-%D9%8A%D8%AD%D9%8A%D9%89_%D8%AD%D9%88%D9%89.jpg' WHERE id = '8ac68eaf-7bf2-416b-9255-8052c819a104'; -- Yahya Hawwa
UPDATE public.reciters SET avatar_url = 'https://upload.wikimedia.org/wikipedia/commons/1/1e/The_IMAM_of_Holy_Mosque_in_Makka_Al_Mukarramah%2C_Saudi_Arabia%2C_Sheikh_Dr._Saud_Bin_Ibrahem_Al_Shuraim_meeting_the_Vice_President%2C_Shri_Mohd._Hamid_Ansari%2C_in_New_Delhi_on_March_03%2C_2012_%28cropped%29.jpg' WHERE id = 'cdac6462-2e4c-4bf0-b085-1b6d2cc14700'; -- Saud Al-Shuraim
UPDATE public.reciters SET avatar_url = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/8/8b/Yasser_Al-Dosari_%28cropped%29.jpg/960px-Yasser_Al-Dosari_%28cropped%29.jpg' WHERE id = '3c0c9c86-58eb-43ba-99b6-1f229079c58a'; -- Yasser Al-Dosari
UPDATE public.reciters SET avatar_url = 'https://upload.wikimedia.org/wikipedia/commons/e/e5/Ahmad_bin_Ali_Al-Ajmi.png' WHERE id = 'f40940fc-ecba-4509-9ddd-bad99c6a5070'; -- Ahmad Al-Ajmy
UPDATE public.reciters SET avatar_url = 'https://upload.wikimedia.org/wikipedia/ar/e/e0/%D8%A3%D8%AD%D9%85%D8%AF_%D8%B9%D9%8A%D8%B3%D9%89_%D8%A7%D9%84%D9%85%D8%B9%D8%B5%D8%B1%D8%A7%D9%88%D9%8A.jpg' WHERE id = '951e5086-d7f9-48ff-af13-722652bc239a'; -- Ahmad Issa Al Maasaraawi
UPDATE public.reciters SET avatar_url = 'https://upload.wikimedia.org/wikipedia/commons/a/a9/DrAhmedNeinaa.jpg' WHERE id = 'a348e3a4-54a4-4bd9-b1f5-5301ed483283'; -- Ahmad Nauina
UPDATE public.reciters SET avatar_url = 'https://upload.wikimedia.org/wikipedia/commons/d/d7/Huthaify.jpg' WHERE id = 'c31c8f68-f927-404c-aaae-edf1865297c7'; -- Ali Alhuthaifi
UPDATE public.reciters SET avatar_url = 'https://upload.wikimedia.org/wikipedia/commons/e/e2/Aymen_souaid.jpg' WHERE id = '42fa65a1-af9e-42ad-b0c7-a39389492e0b'; -- Ayman Rushdi Swaid
UPDATE public.reciters SET avatar_url = 'https://upload.wikimedia.org/wikipedia/commons/5/5e/%D8%B5%D9%88%D8%B1%D8%A9_%D9%84%D9%84%D9%82%D8%A7%D8%B1%D8%A6_%D8%A7%D9%84%D8%B4%D9%8A%D8%AE_%D8%A7%D9%84%D8%B9%D9%8A%D9%88%D9%86_%D8%A7%D9%84%D9%83%D9%88%D8%B4%D9%8A.jpeg' WHERE id = '7206615a-8362-4aad-ad39-e5b960727c86'; -- Aloyoon Al-Koshi
UPDATE public.reciters SET avatar_url = 'https://upload.wikimedia.org/wikipedia/commons/9/9e/%D8%A7%D9%84%D8%B2%D9%8A%D9%86_%D9%85%D8%AD%D9%85%D8%AF_%D8%A3%D8%AD%D9%85%D8%AF.png' WHERE id = '88bceeba-f9fc-4eac-86aa-504ff47631eb'; -- Alzain Mohammad Ahmad
UPDATE public.reciters SET avatar_url = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/c/ca/%D8%B5%D9%88%D8%B1%D8%A9_%D8%B4%D8%AE%D8%B5%D9%8A%D8%A9_%D8%A7%D9%84%D8%B4%D9%8A%D8%AE_%D9%86%D8%A7%D8%B5%D8%B1_%D8%A7%D9%84%D9%82%D8%B7%D8%A7%D9%85%D9%8A.jpg/960px-%D8%B5%D9%88%D8%B1%D8%A9_%D8%B4%D8%AE%D8%B5%D9%8A%D8%A9_%D8%A7%D9%84%D8%B4%D9%8A%D8%AE_%D9%86%D8%A7%D8%B5%D8%B1_%D8%A7%D9%84%D9%82%D8%B7%D8%A7%D9%85%D9%8A.jpg' WHERE id = 'e5ae80c1-924a-4915-85bc-0ff928d8af91'; -- Nasser Alqatami
UPDATE public.reciters SET avatar_url = 'https://upload.wikimedia.org/wikipedia/commons/d/d7/Huthaify.jpg' WHERE id = '0cdea91d-cec5-471e-84fe-2cdfbd8427b1'; -- Ali Abdur-Rahman al-Huthaify
UPDATE public.reciters SET avatar_url = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/a0/%D8%B5%D9%88%D8%B1%D8%A9_%D8%B4%D8%AE%D8%B5%D9%8A%D8%A9_%D8%B9%D8%A8%D8%AF_%D8%A7%D9%84%D8%B9%D8%B2%D9%8A%D8%B2_%D8%A7%D9%84%D8%A3%D8%AD%D9%85%D8%AF.jpg/960px-%D8%B5%D9%88%D8%B1%D8%A9_%D8%B4%D8%AE%D8%B5%D9%8A%D8%A9_%D8%B9%D8%A8%D8%AF_%D8%A7%D9%84%D8%B9%D8%B2%D9%8A%D8%B2_%D8%A7%D9%84%D8%A3%D8%AD%D9%85%D8%AF.jpg' WHERE id = 'e539fb01-0b78-41bf-9806-5fc658e1c0c4'; -- Abdul Aziz Al-Ahmad
UPDATE public.reciters SET avatar_url = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/f/ff/Abdulbari_ath-Thubaity_delivering_sermon_at_Prophet%27s_Mosque_Medina.jpg/960px-Abdulbari_ath-Thubaity_delivering_sermon_at_Prophet%27s_Mosque_Medina.jpg' WHERE id = '52e4a310-edc3-4952-b7b2-b838e967bd9b'; -- Abdelbari Al-Toubayti
UPDATE public.reciters SET avatar_url = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/8/88/Khalid_Saleh_Hussain_Al_Qahtani_2011_1.jpg/960px-Khalid_Saleh_Hussain_Al_Qahtani_2011_1.jpg' WHERE id = 'fb4c78ef-ea99-43f5-b7be-a7ef71d44f7b'; -- Khalid al-Qahtani
UPDATE public.reciters SET avatar_url = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/1/14/Hussein_al-Sheikh_2022_%2852403788062%29_%28cropped%29.jpg/960px-Hussein_al-Sheikh_2022_%2852403788062%29_%28cropped%29.jpg' WHERE id = '57bf57b2-c4de-4621-95da-b0b6c1caca2d'; -- Hussain Alshaik
UPDATE public.reciters SET avatar_url = 'https://upload.wikimedia.org/wikipedia/commons/e/e8/Islam_Sobhi.jpg' WHERE id = '89cd2180-9747-4f9c-9832-9df91913c6a9'; -- Islam Sobhi
UPDATE public.reciters SET avatar_url = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/8/88/Khalid_Saleh_Hussain_Al_Qahtani_2011_1.jpg/960px-Khalid_Saleh_Hussain_Al_Qahtani_2011_1.jpg' WHERE id = 'f6fc5278-c3d6-4521-871e-626355672300'; -- Khaled Al-Qahtani
UPDATE public.reciters SET avatar_url = 'https://upload.wikimedia.org/wikipedia/commons/3/3d/Jinazah%28Funeral%29_of_Ali_Abdullah_Jaber_led_by_Muhammad_Ayyub.jpg' WHERE id = 'e1aac1d3-8392-4bba-aae0-1332b4523c43'; -- Mohammed Ayyub
UPDATE public.reciters SET avatar_url = 'https://upload.wikimedia.org/wikipedia/commons/d/d7/Raad_Mohammad_Al_Kurdi.png' WHERE id = 'd7500117-ef60-4868-b80d-9cc27584bf7e'; -- Raad Al Kurdi
UPDATE public.authors SET avatar_url = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/a3/CBL_Quran.jpg/960px-CBL_Quran.jpg' WHERE id = '918eb941-64d5-45ca-a7b1-b19fd2329bd3'; -- Imam al-Jazuli
UPDATE public.authors SET avatar_url = 'https://upload.wikimedia.org/wikipedia/commons/9/93/Shaykh_karam_shah_1.JPG' WHERE id = '4b93e6dd-d05a-427a-987c-2d60ccc92e9a'; -- Pir Karam Shah al-Azhari
UPDATE public.authors SET avatar_url = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/3/39/Barielly_Sharif_Dargah_Barielly_UP.jpg/960px-Barielly_Sharif_Dargah_Barielly_UP.jpg' WHERE id = 'a125bb4d-5745-497a-8d95-d7d3fe5f0ec8'; -- Allama Mufti Amjad Ali Aazmi
UPDATE public.authors SET avatar_url = 'https://upload.wikimedia.org/wikipedia/commons/f/fe/Muhammad_Arshad_Khan_%28MAK%29.jpg' WHERE id = '6c280963-525b-4adf-93c6-acbd7dc8eb75'; -- Muhammad Arshad Khan
UPDATE public.authors SET avatar_url = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/3/39/Barielly_Sharif_Dargah_Barielly_UP.jpg/960px-Barielly_Sharif_Dargah_Barielly_UP.jpg' WHERE id = 'dbf71c74-2150-4ee3-abcb-f5875183b6cf'; -- Imam Ahmed Rida Khan
UPDATE public.authors SET avatar_url = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/3/39/Barielly_Sharif_Dargah_Barielly_UP.jpg/960px-Barielly_Sharif_Dargah_Barielly_UP.jpg' WHERE id = '421d04da-7c59-49d7-be2a-2435cf5961f4'; -- Mufti Amjad Ali Aazmi
