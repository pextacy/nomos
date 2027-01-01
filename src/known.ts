/**
 * Names under which well-known listed organisations are known in other languages, where the lists give them only in
 * English or in transcription. Names are compared by spelling, so a translation is out of reach without this table.
 * They find an entry and never prove it: the lists do not state them, so an answer through them is at most "possible".
 * The entry is found by its name on the list; when it is delisted, its line here stops working by itself.
 */
export interface KnownOrganisation {
  /** Main names or strong aliases, as the lists write them. */
  listed: string[];
  names: string[];
}

export const KNOWN_ORGANISATIONS: KnownOrganisation[] = [
  {
    listed: ["Islamic Revolutionary Guard Corps"],
    names: [
      "Devrim Muhafızları", "Devrim Muhafızları Ordusu", "İran Devrim Muhafızları", "İran Devrim Muhafızları Ordusu", "İslam Devrimi Muhafızları Ordusu",
      "Gardiens de la révolution", "Gardiens de la révolution islamique", "Corps des gardiens de la révolution islamique",
      "Revolutionsgarden", "Iranische Revolutionsgarden", "Islamische Revolutionsgarde", "Korps der Islamischen Revolutionsgarden",
      "Guardia Revolucionaria Islámica", "Guardia Revolucionaria de Irán", "Cuerpo de la Guardia Revolucionaria Islámica", "Guardianes de la Revolución Islámica",
      "Корпус стражей исламской революции", "КСИР", "الحرس الثوري", "الحرس الثوري الإيراني", "حرس الثورة الإسلامية", "سپاه پاسداران", "سپاه پاسداران انقلاب اسلامی",
    ],
  },
  {
    listed: ["Islamic Revolutionary Guard Corps (IRGC)-Qods Force", "IRGC Qods Force"],
    names: ["Kudüs Gücü", "Force Al-Qods", "Fuerza Quds", "Силы Кудс", "فيلق القدس", "نیروی قدس", "سپاه قدس"],
  },
  {
    listed: ["Islamic State of Iraq and the Levant", "Islamic State in Iraq and the Levant"],
    names: [
      "İslam Devleti", "Irak ve Şam İslam Devleti", "IŞİD", "État islamique", "État islamique en Irak et au Levant", "Islamischer Staat", "Islamischer Staat im Irak und in der Levante",
      "Estado Islámico", "Estado Islámico de Irak y el Levante", "Исламское государство", "Исламское государство Ирака и Леванта", "ИГИЛ",
      "الدولة الإسلامية", "تنظيم الدولة الإسلامية", "الدولة الإسلامية في العراق والشام",
    ],
  },
  { listed: ["Al Qaeda", "Al-Qaida"], names: ["El Kaide", "El Kaide Terör Örgütü", "Аль-Каида", "تنظيم القاعدة"] },
  { listed: ["Hamas"], names: ["Hamas Hareketi", "İslami Direniş Hareketi", "ХАМАС", "Исламское движение сопротивления", "حماس", "حركة حماس", "حركة المقاومة الإسلامية"] },
  { listed: ["Hizballah"], names: ["Lübnan Hizbullahı", "Хезболла", "حزب الله", "حزب الله اللبناني"] },
  { listed: ["Kurdistan Workers' Party"], names: ["Kürdistan İşçi Partisi", "Arbeiterpartei Kurdistans", "Parti des travailleurs du Kurdistan", "Рабочая партия Курдистана", "حزب العمال الكردستاني"] },
  { listed: ["Palestine Islamic Jihad - Shaqaqi Faction", "Palestinian Islamic Jihad"], names: ["Filistin İslami Cihad", "Filistin İslami Cihad Hareketi", "Jihad islamique palestinien", "حركة الجهاد الإسلامي في فلسطين"] },
  { listed: ["Ansarallah"], names: ["Husiler", "Huthi-Miliz", "Хуситы", "أنصار الله", "الحوثيون"] },
  { listed: ["Al-Nusrah Front"], names: ["Nusra Cephesi", "El Nusra Cephesi", "Front al-Nosra", "Джебхат ан-Нусра", "جبهة النصرة"] },
  {
    listed: ["National Iranian Oil Company"],
    names: [
      "شرکت ملی نفت ایران", "شركة النفط الوطنية الإيرانية", "İran Ulusal Petrol Şirketi", "İran Milli Petrol Şirketi", "Compagnie nationale iranienne du pétrole",
      "Société nationale iranienne du pétrole", "Nationale Iranische Ölgesellschaft", "Compañía Nacional Iraní del Petróleo", "Национальная иранская нефтяная компания",
    ],
  },
  { listed: ["National Iranian Tanker Company"], names: ["شرکت ملی نفتکش ایران", "İran Ulusal Tanker Şirketi", "Национальная иранская танкерная компания"] },
  {
    listed: ["Central Bank of Iran"],
    names: ["بانک مرکزی ایران", "بانک مرکزی جمهوری اسلامی ایران", "البنك المركزي الإيراني", "İran Merkez Bankası", "Banque centrale d'Iran", "Iranische Zentralbank", "Banco Central de Irán", "Центральный банк Ирана"],
  },
  { listed: ["Islamic Republic of Iran Shipping Lines", "Islamic Republic of Iran Shipping Lines (IRISL)"], names: ["کشتیرانی جمهوری اسلامی ایران", "İran İslam Cumhuriyeti Denizcilik Hatları"] },
  { listed: ["Atomic Energy Organization of Iran", "Atomic Energy Organisation of Iran"], names: ["سازمان انرژی اتمی ایران", "İran Atom Enerjisi Kurumu", "منظمة الطاقة الذرية الإيرانية"] },
  { listed: ["Mahan Air"], names: ["هواپیمایی ماهان", "ماهان ایر"] },
  { listed: ["Foreign Trade Bank", "Mooyokbank"], names: ["조선무역은행", "朝鲜贸易银行", "朝鮮貿易銀行"] },
  { listed: ["Russian Direct Investment Fund"], names: ["Российский фонд прямых инвестиций", "РФПИ", "Rusya Doğrudan Yatırım Fonu"] },
  {
    listed: ["Donetsk People's Republic", "So-called “Donetsk People’s Republic”"],
    names: ["Donetsk Halk Cumhuriyeti", "Донецкая народная республика", "Volksrepublik Donezk", "République populaire de Donetsk"],
  },
  {
    listed: ["Luhansk People's Republic", "So-called “Luhansk People’s Republic”"],
    names: ["Luhansk Halk Cumhuriyeti", "Луганская народная республика", "Volksrepublik Luhansk", "République populaire de Louhansk"],
  },
];
