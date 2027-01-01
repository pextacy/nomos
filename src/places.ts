/** Country names that both lookups understand, beyond the English ones, and the registers of these countries. */

/** Languages whose country names are read. Each one costs about 2 ms when the service starts. */
export const PLACE_LANGUAGES: readonly string[] = [
  "en", "de", "fr", "es", "it", "pt", "nl", "tr", "ru", "ja", "zh", "ar",
  "pl", "da", "sv", "nb", "fi", "el", "uk", "fa", "ko", "he", "cs", "hu", "ro", "bg", "sr", "vi", "id",
  "hr", "sk", "sl", "et", "lv", "lt", "sq", "mk", "az", "ka", "kk", "hy", "th", "ur", "ms",
];

const ALIASES = `ingiltere:GB|büyük britanya:GB|birleşik krallık:GB|amerika:US|abd:US|amerika birleşik devletleri:US|çin halk cumhuriyeti:CN
bae:AE|dubai:AE|dubayi:AE|abu dabi:AE|çek cumhuriyeti:CZ|makedonya:MK|beyaz rusya:BY|türkiye cumhuriyeti:TR|turkey:TR|turkiye:TR
hollanda:NL|güney kore:KR|kuzey kore:KP|suudi arabistan:SA|rusya federasyonu:RU|iran islam cumhuriyeti:IR|suriye arap cumhuriyeti:SY
almanya federal cumhuriyeti:DE|bundesrepublik deutschland:DE|brd:DE|grossbritannien:GB|england:GB|amerika birlesik devletleri:US|holland:NL
vereinigte staaten von amerika:US|die schweiz:CH|die niederlande:NL|die türkei:TR|tschechische republik:CZ|weissrussland:BY
grande-bretagne:GB|angleterre:GB|les états-unis:US|états-unis d'amérique:US|république française:FR|la france:FR|les pays-bas:NL|hollande:NL|république tchèque:CZ|biélorussie:BY
gran bretaña:GB|inglaterra:GB|eeuu:US|ee uu:US|estados unidos de américa:US|holanda:NL|reino de españa:ES|república checa:CZ
gran bretagna:GB|inghilterra:GB|stati uniti d'america:US|olanda:NL|repubblica italiana:IT|repubblica ceca:CZ|grã-bretanha:GB|república portuguesa:PT|eua:US
rzeczpospolita polska:PL|republic of poland:PL|wielka brytania:GB|anglia:GB|stany zjednoczone ameryki:US|usa:US|storbritannien:GB|storbritannia:GB|förenta staterna:US|amerikas förenta stater:US
сша:US|америка:US|англия:GB|рф:RU|оаэ:AE|эмираты:AE|кнр:CN|корея:KR|голландия:NL|белоруссия:BY|молдавия:MD|велика британія:GB|англія:GB|рб:BY
αγγλία:GB|ηπα:US|αμερική:US|انگلیس:GB|آمریکا:US|امارات:AE|جمهوری اسلامی ایران:IR|أمريكا:US|الولايات المتحدة الأمريكية:US|بريطانيا:GB|الإمارات:AE|المملكة العربية السعودية:SA|كوريا الجنوبية:KR
美國:US|英國:GB|韓國:KR|南韓:KR|德國:DE|法國:FR|俄國:RU|中华人民共和国:CN|中華人民共和國:CN|台灣:TW|臺灣:TW|香港:HK|澳門:MO|瑞士联邦:CH
米国:US|アメリカ:US|英国:GB|ドイツ連邦共和国:DE|大韓民国:KR|北朝鮮:KP|대한민국:KR|한국:KR|미합중국:US|조선민주주의인민공화국:KP|אנגליה:GB|ארהב:US`;

/** Everyday names, in lower case as people write them. Each user folds the key its own way. */
export const PLACE_ALIASES: ReadonlyMap<string, string> = new Map(
  ALIASES.split(/[|\n]/).map((pair) => pair.split(":") as [string, string]),
);

// ---------------------------------------------------------------- registers

/**
 * Registration authorities by the digits of their GLEIF code (RA000585 is 585), named as in GLEIF's Registration
 * Authorities List 1.9 of 2026-09-30, shortened. The list has over 1,100; these are the usual company registers
 * and the sources that are easily mistaken for one, such as tax offices and bank supervisors.
 */
const AUTHORITIES = `2:National Registration Center|3:National Center of the Trade Register|9:Federal Administration of Public Revenues
10:Registro Nacional de Sociedades, Ministerio de Justicia y Derechos Humanos
11:State Register of Legal Entities, Ministry of Justice of the Republic of Armenia|13:Australian Business Register of the Australian Taxation Office
14:Register of Companies, The Australian Securities and Investment Commission|17:Commercial Register, Federal Ministry of Justice
19:State Register of Commercial Entities, Ministry of Taxes of the Republic of Azerbaijan
20:Companies Register, Registrar General Department of the Bahamas|21:Commercial Registration, Bahrain Ministry Of Industry And Commerce
22:Companies Register, Office of the Registrar of Joint Stock Companies and Firms|23:Corporate Affairs and Intellectual Property Office
24:United State Register of Legal Entities and Individual Entrepreneurs, Ministry of Justice of the Republic of Belarus
25:Crossroad Bank of Enterprises, Federal Public Service Economy
26:Belize Companies & Corporate Affairs Registry, Belize Financial Services Commission|28:Companies Register, Registrar of Companies
34:Registers of Business Entities in Bosnia and Herzegovina, Local Courts|63:Register of Companies, Registry of Corporate Affairs
65:Commercial Register, Registry Agency|72:Corporate Registry, Corporations Canada|73:Corporate Registry, Ministry of Service Alberta
74:Corporate Registry, BC Registry Services|75:Companies Registry, Companies Office|76:Corporate Registry, Service New Brunswick
77:Registry of Companies, Service Newfoundland and Labrador|78:Registry of Joint Stock Companies, Service Nova Scotia
79:Corporate Registry, Ministry of Government and Consumer Services
80:Prince Edward Island Corporate/Business Names Registry, Department of Justice and Public Safety|81:Enterprise Register
82:Saskatchewan Corporate Registry, Information Services Corporation|83:Corporate Registry, Corporate Registries
84:Corporate Registry, Corporate Registries|85:Corporate Registry, Corporate Affairs|86:Registry of Companies, General Registry
90:Registry of Commerce, Directorate General of Taxation
92:National Enterprise Credit Information Publicity System, State Administration for Market Regulation
154:Register of Legal Persons, National Register of Costa Rica|156:Croatian Court Registry
160:Trade Register, Chamber of Commerce and Industry Curaçao|161:Companies Section, Department of Registrar of Companies and Official Receiver
163:Commercial Register, Ministry of Justice|168:Register of Economic Entities, Ministry of Finance
170:Central Business Register, Danish Business Authority|175:Registro Mercantil, Chamber of Commerce and Production of Santo Domingo
178:Superintendence of Companies and Securities|181:Commercial Register, Centre of Registers and Information Systems
185:Company Register, Company Registration Authority|188:The Business Information System, Finnish Patent and Registration Office
189:Register of Companies, National Institute of Statistics and Economic Studies|192:Register of Commerce and Companies, Infogreffe
196:National Agency of Public Registry|372:Company Register, Bundesanzeiger|373:Federal Financial Supervisory Authority|375:Companies House Gibraltar
376:Athens Chamber of Commerce and Industry|382:Commerce Register of The Republic of Guatemala|383:Limited Companies Register, Guernsey Registry
388:Companies Registry of Hong Kong|389:Business Registration Office, Inland Revenue Department of Hong Kong
391:National Company Register and Company Information System|393:Register of Enterprises, Directorate of Internal Revenue
394:Companies Register, Ministry of Corporate Affairs|400:Company Directory, Ministry of Trade|402:Companies Register, Companies Registration Office
404:Registers for financial service providers and collective investment schemes, Central Bank of Ireland|405:Companies Registry of the Isle of Man
406:Israeli Corporations Authority|407:Business Register, Infocamere|410:The Italian Companies and Stock Exchange Commission
412:Companies Registration, Legal Affairs Bureau|413:Register of funds, Financial Services Agency
414:Company Registry, Jersey Financial Services Commission Companies Registry|415:Companies Control Department
416:National Register of Business Identification Codes, Ministry of Justice of the Republic of Kazakhstan
419:Corporation registration, Supreme Court Registry|420:Kuwait Chamber of Commerce and Industry
423:Commerce Register, Register of Enterprises of the Republic of Latvia|425:Commercial register, Ministry of Justice|427:Liberia Business Registry
428:Commercial Register, Office of Justice|430:Register of Legal Entities, Centre of Registers of Lithuania
432:Trade and Company Register, Luxembourg Business Registers|437:Central Register of the Republic of Macedonia
439:Corporate Registry, Companies Commission of Malaysia|443:Registry of Companies, Malta Business Registry
444:Marshall Islands Maritime and Corporate Administrators|447:Corporate and Business Registration Department
449:Taxpayer Register, Tax Administration Agency|451:State Register of Legal Entities, State Chamber of Registration
452:Registry of Commerce and Industry|455:Central Registry of Business Entities of the Tax Administration
457:Central Trade Register, Moroccan Industrial and Commercial Property Office|463:Business Register of the Netherlands Chamber of Commerce (KVK)
466:Companies Register, Companies Office|469:Company Registry, Corporate Affairs Commission
472:The Register of Business Enterprises, The Brønnøysund Register Centre
473:The Central Coordinating Register for Legal Entities, The Brønnøysund Register Centre
474:National Business Register, Ministry of Commerce and Industry|475:Corporate Registry, Securities and Exchange Commission
478:Public Registry of Panama|480:Ministry of Industry and Commerce|481:Unified Business Opening System
482:Public Register of Commerce, National Public Registry|483:Companies Register, Securities and Exchange Commission|484:National Court Register (KRS)
486:Central Registration and Information on Business, Ministry of Enterprise and Technology
487:Commercial Register, Institute of Registries and Notary|493:Registry of Corporations and Entities, Puerto Rico Department of State
494:Commercial Registration, Ministry of Commerce and Industry|495:Companies register, Companies Registration Office
497:National Trade Register Office|499:Unified State Register of Legal Entities (EGRUL)
508:St. Vincent & the Grenadines Commerce & Intellectual Property Office|511:Registry of Companies, Chamber of Commerce San Marino
513:Kingdom of Saudi Arabia Commercial Register, Ministry of Commerce and Industry
517:Business Entities Register - Companies, Serbian Business Registers Agency|520:Seychelles Financial Services Authority
521:Seychelles Business Registry|523:Business Registry, Accounting and Corporate Regulatory Authority|526:Business Register, Ministry of Justice
529:Slovenian Business Register (AJPES)|531:Corporate Registers, Companies and Intellectual Property Commission
533:Commercial Registry, Registrars of Spain|535:Tax Agency|540:Department of Registrar of Companies
544:Companies Register, Swedish Companies Registration Office|546:Swedish Tax Authority|548:UID-Register, Federal Statistical Office
549:Commercial Register, Ministry of Justice|551:Ministry of Economic Affairs|554:Business Register, Department of Business Development
560:Central Registry Number System (MERSIS)|561:Turkish Trade Registry Gazette
567:United State Register of Legal Entities and Individual Entrepreneurs of Ukraine, State Enterprise Information Resource Centre
568:Abu Dhabi Commercial Directory, Abu Dhabi Department of Economic Development
569:Register of Companies, Abu Dhabi Global Market Registration Authority|573:Department of Economic Development - Dubai|574:Dubai Airport Free Zone
575:Fujairah Free Zone Company Listing|580:Hamriyah Free Zone Authority|581:Sharjah Chamber of Commerce and Industry
582:Sharjah Airport International Free Zone|585:Companies House, England and Wales|586:Companies House, Northern Ireland|587:Companies House, Scotland
588:Mutuals Public Register, Financial Conduct Authority|589:Charity Commission for England and Wales|594:Alaska Division of Corporations
597:Arizona Corporation Commission|601:Department of Consumer and Regulatory Affairs, District of Columbia|602:Delaware Division of Corporations
603:Florida Division of Corporations|605:Business Registration Division of Hawaii|613:Secretary of the Commonwealth of Massachusetts
614:Maryland Department of Assessments and Taxation|616:Michigan Department of Licensing and Regulatory Affairs
625:New Jersey Division of Revenue and Enterprise Services|628:New York Department of State, Division of Corporations
632:Pennsylvania Department of State|636:Tennessee Department of State|638:Utah Division of Corporations and Commercial Code
639:Virginia State Corporation Commission|642:Wisconsin Department of Financial Institutions|645:General Directorate of Registries
646:Register of Associations and Legal Entities, Ministry of Justice|649:Agency of Business Registration
654:National Official Business Register, Central Statistical Office of Poland|657:Business registration, National Tax Service
660:Public Register, Dubai International Financial Centre|665:EDGAR, Securities and Exchange Commission|666:Foundations Register, Guernsey Registry
667:Limited Partnerships Register, Guernsey Registry|668:Limited Liability Partnerships Register, Guernsey Registry
670:Trade Register, Ministry of Interior|681:National Registry for Legal Entity, Brazilian Internal Revenue Service
685:General Commercial Registry, Union of Hellenic Chambers
687:Trade Information System Austria, Federal Ministry for Digitization and Business Location
693:International Business Companies Registry, Belize Financial Services Commission|703:Public Register of Commerce, Ministry of Economy
715:Dubai Multi Commodities Center Public Directory, Dubai Multi Commodities Center Free Zone|730:Bulstat Registry, Registry Agency
744:BankFind Suite, Federal Deposit Insurance Corporation|745:Registry of federally insured credit unions, National Credit Union Administration
746:Registry of insurance companies, National Association of Insurance Commissioners
748:National Information Center, Federal Financial Institutions Examination Council|749:New Zealand Business Number Register, Companies Office
752:National Economic Register, Ministry of Economy|753:RAK International Corporate Centre Registry|754:GST Portal, Goods and Services Tax Network
758:National Register of Enterprises|763:Company Registry, Directorate General for Legal Administrative Affairs, Ministry of Law and Human Rights
776:Tax Register Information System, Revenue Agency|785:Register of Companies and Societies, Ministry of Economy, Development and Tourism
792:OCC registry of national banks, Office of the Comptroller of the Currency|878:Register of supervised entities, Financial Supervisory Authority
941:Corporate Online Registry, Labuan Financial Services Authority|1046:Register of Collective Investment Undertakings, Federal Public Service Finance
1075:Corporate Number Publication Site, National Tax Agency|1108:Electronically Integrated Business Licensing System, Ministry of Investment
1129:National Business Register, National Institute of Industrial Property
1184:Investment Adviser Public Disclosure, Investment Adviser Registration Depository|1185:Tax Registry, General Department of Taxation`;
/** US states where the Secretary of State keeps the register. */
const STATE_AUTHORITIES = `595:Alabama|596:Arkansas|598:California|599:Colorado|600:Connecticut|604:Georgia|606:Iowa|607:Idaho|608:Illinois|609:Indiana|610:Kansas|611:Kentucky
612:Louisiana|615:Maine|617:Minnesota|618:Missouri|619:Mississippi|620:Montana|621:North Carolina|622:North Dakota|623:Nebraska|624:New Hampshire
626:New Mexico|627:Nevada|629:Ohio|630:Oklahoma|631:Oregon|633:Rhode Island|634:South Carolina|635:South Dakota|637:Texas|640:Vermont|641:Washington
643:West Virginia|644:Wyoming`;
/** German register courts. */
const COURTS = `197:Aachen|199:Altenburg|200:Amberg|201:Ansbach|202:Apolda|203:Arnsberg|204:Arnstadt|205:Aschaffenburg|206:Augsburg|207:Aurich|208:Bad Hersfeld
209:Bad Homburg v. d. Höhe|210:Bad Kreuznach|213:Bad Oeynhausen|214:Bad Salzungen|215:Bamberg|216:Bayreuth|217:Berlin-Charlottenburg|218:Bielefeld
219:Bochum|220:Bonn|221:Braunschweig|222:Bremen|224:Chemnitz|225:Coburg|226:Coesfeld|227:Cottbus|228:Darmstadt|229:Deggendorf|230:Dortmund|231:Dresden
232:Duisburg|233:Düren|234:Düsseldorf|235:Eisenach|236:Erfurt|238:Eschwege|239:Essen|240:Flensburg|241:Frankfurt (Oder)|242:Frankfurt am Main
243:Freiburg|244:Friedberg (Hessen)|245:Fritzlar|246:Fulda|247:Fürth|249:Gelsenkirchen|250:Gera|251:Gießen|252:Gotha|253:Göttingen|255:Greiz
257:Gütersloh|258:Hagen|259:Hamburg|260:Hamm|261:Hanau|262:Hannover|263:Heilbad Heiligenstadt|266:Hildburghausen|267:Hildesheim|268:Hof|269:Homburg
271:Ingolstadt|272:Iserlohn|273:Jena|274:Kaiserslautern|275:Kassel|276:Kempten|277:Kiel|278:Kleve|279:Koblenz|280:Köln|281:Königstein im Taunus
282:Korbach|283:Krefeld|284:Landau in der Pfalz|285:Landshut|286:Lebach|287:Leipzig|288:Lemgo|289:Limburg a. d. Lahn|290:Lübeck
291:Ludwigshafen am Rhein|293:Lüneburg|295:Mainz|296:Mannheim|297:Marburg|298:Meiningen|299:Memmingen|300:Merzig|301:Mönchengladbach|302:Montabaur
303:Mühlhausen|304:München|305:Münster|306:Neubrandenburg|307:Neunkirchen|308:Neuruppin|309:Neuss|310:Nordhausen|311:Nürnberg|313:Offenbach am Main
314:Oldenburg|315:Osnabrück|316:Ottweiler|317:Paderborn|319:Passau|320:Pinneberg|321:Pößneck|322:Potsdam|324:Recklinghausen|325:Regensburg|328:Rostock
329:Rudolstadt|331:Saarbrücken|332:Saarlouis|333:Sankt Ingbert|334:Sankt Wendel|336:Schweinfurt|337:Schwerin|338:Siegburg|339:Siegen|342:Sömmerda
343:Sondershausen|344:Sonneberg|345:Stadthagen|346:Stadtroda|347:Steinfurt|348:Stendal|349:Stralsund|350:Straubing|351:Stuttgart|352:Suhl|353:Tostedt
354:Traunstein|355:Ulm|356:Völklingen|358:Walsrode|362:Weiden i.d. OPf.|363:Weimar|364:Wetzlar|365:Wiesbaden|368:Wittlich|369:Wuppertal|370:Würzburg
371:Zweibrücken`;

const pairs = (text: string): [number, string][] =>
  text.split(/[|\n]/).map((p) => [Number(p.slice(0, p.indexOf(":"))), p.slice(p.indexOf(":") + 1)]);
const AUTHORITY_NAMES: ReadonlyMap<number, string> = new Map([
  ...pairs(AUTHORITIES),
  ...pairs(STATE_AUTHORITIES).map(([id, state]): [number, string] => [id, `Secretary of State of ${state}`]),
  ...pairs(COURTS).map(([id, court]): [number, string] => [id, `Commercial Register, Local Court ${court}`]),
]);

/** Name of a register from its GLEIF code; the code itself when we do not know it; null for GLEIF's "none" codes. */
export function authorityName(code: string | null): string | null {
  if (!code || /^RA(?:777777|888888|999999)$/.test(code)) return null;
  const id = /^RA(\d{6})$/.exec(code)?.[1];
  return (id && AUTHORITY_NAMES.get(Number(id))) || code;
}

/**
 * Public site of the register, or of the office that keeps it. Each link answered a GET on 2026-12-31. Registers
 * that refused it (among them those of Ireland, India, Lithuania and mainland China) are left out.
 */
const REGISTERS = `GB|Companies House|https://find-and-update.company-information.service.gov.uk/
DE|Handelsregister, the common register portal of the German states|https://www.handelsregister.de/
FR|National Business Register, kept by INPI|https://www.inpi.fr/
ES|Registro Mercantil, Registradores de España|https://www.registradores.org/
IT|Registro Imprese, the register of the chambers of commerce|https://www.registroimprese.it/
NL|Business Register of the Netherlands Chamber of Commerce (KVK)|https://www.kvk.nl/en/search/
BE|Crossroads Bank for Enterprises|https://kbopub.economie.fgov.be/kbopub/zoeknummerform.html?lang=en
LU|Luxembourg Business Registers|https://www.lbr.lu/
CH|Zefix, the central business name index|https://www.zefix.ch/
AT|Firmenbuch, through JustizOnline|https://justizonline.gv.at/jop/web/firmenbuchabfrage
LI|Commercial Register of Liechtenstein|https://handelsregister.li/
DK|Central Business Register (CVR), through the Virk portal|https://virk.dk/
SE|Swedish Companies Registration Office (Bolagsverket)|https://www.bolagsverket.se/
NO|Brønnøysund Register Centre|https://www.brreg.no/en/
FI|Business Information System (YTJ)|https://tietopalvelu.ytj.fi/
EE|e-Business Register (e-Äriregister)|https://ariregister.rik.ee/eng
LV|Register of Enterprises of Latvia|https://www.ur.gov.lv/en/
PL|National Court Register (KRS)|https://ekrs.ms.gov.pl/
CZ|Public Register of the Ministry of Justice|https://or.justice.cz/ias/ui/rejstrik
SK|Business Register of the Slovak Republic|https://www.orsr.sk/
HU|company information service of the Ministry of Justice (e-Cégjegyzék)|https://www.e-cegjegyzek.hu/
BG|Registry Agency of Bulgaria|https://portal.registryagency.bg/en/
HR|Court Register (Sudski registar)|https://sudreg.pravosudje.hr/
SI|Slovenian Business Register (AJPES)|https://www.ajpes.si/
GR|General Commercial Registry (G.E.MI.)|https://publicity.businessportal.gr/
CY|Department of Registrar of Companies and Intellectual Property|https://www.companies.gov.cy/en/
MT|Malta Business Registry|https://mbr.mt/
PT|online registers of the Ministry of Justice (Registo Comercial)|https://registo.justica.gov.pt/
TR|Turkish Trade Registry Gazette|https://www.ticaretsicil.gov.tr/
UA|Unified State Register of Ukraine|https://usr.minjust.gov.ua/
RU|Unified State Register of Legal Entities (EGRUL)|https://egrul.nalog.ru/index.html
GE|National Agency of Public Registry|https://napr.gov.ge/
IL|Israeli Corporations Authority|https://ica.justice.gov.il/GenericCorporarionInfo/SearchCorporation?unit=8
SA|Ministry of Commerce, which keeps the commercial register|https://mc.gov.sa/en/
SG|Bizfile, the register of the Accounting and Corporate Regulatory Authority|https://www.bizfile.gov.sg/
HK|Companies Registry of Hong Kong|https://www.cr.gov.hk/en/home/index.htm
JP|Corporate Number Publication Site of the National Tax Agency|https://www.houjin-bangou.nta.go.jp/en/
MY|SSM e-Info, Companies Commission of Malaysia|https://www.ssm-einfo.my/
ID|Directorate General for Legal Administrative Affairs (AHU Online)|https://ahu.go.id/
TH|Department of Business Development|https://www.dbd.go.th/
VN|National Business Registration Portal|https://dangkykinhdoanh.gov.vn/
AU|Australian Business Register (ABN Lookup)|https://abr.business.gov.au/
NZ|New Zealand Companies Register|https://companies-register.companiesoffice.govt.nz/
ZA|Companies and Intellectual Property Commission|https://www.cipc.co.za/
NG|Corporate Affairs Commission|https://www.cac.gov.ng/
KE|Business Registration Service|https://brs.go.ke/
BR|National Registry of Legal Entities (CNPJ), Receita Federal|https://solucoes.receita.fazenda.gov.br/servicos/cnpjreva/cnpjreva_solicitacao.asp
AR|Registro Nacional de Sociedades|https://www.argentina.gob.ar/justicia/registro-nacional-sociedades
CO|Registro Único Empresarial y Social (RUES)|https://www.rues.org.co/
PE|National Superintendency of Public Registries (SUNARP)|https://www.gob.pe/sunarp
PA|Public Registry of Panama|https://www.registro-publico.gob.pa/
CA|Corporations Canada (federal corporations only; the provinces keep their own registers)|https://ised-isde.canada.ca/cc/lgcy/fdrlCrpSrch.html?locale=en_CA
CA-ON|Ontario Business Registry|https://www.ontario.ca/page/ontario-business-registry
CA-BC|BC Registries|https://www.bcregistry.gov.bc.ca/
US|state business registers, all linked by the National Association of Secretaries of State|https://www.nass.org/business-services/corporate-registration
US-CA|California Secretary of State|https://www.sos.ca.gov/business-programs/business-entities
US-DE|Delaware Division of Corporations|https://icis.corp.delaware.gov/ecorp/entitysearch/namesearch.aspx
US-MN|Minnesota Secretary of State|https://mblsportal.sos.mn.gov/Business/Search
US-NJ|New Jersey business name search|https://www.njportal.com/DOR/BusinessNameSearch
US-OR|Oregon Secretary of State|https://sos.oregon.gov/business/Pages/find.aspx
US-VA|Virginia State Corporation Commission|https://cis.scc.virginia.gov/
US-WA|Washington Secretary of State|https://ccfs.sos.wa.gov/
GG|Guernsey Registry|https://www.guernseyregistry.com/
IM|Companies Registry of the Isle of Man|https://www.gov.im/categories/business-and-industries/companies-registry/
GI|Companies House Gibraltar|https://www.companieshouse.gi/
KY|Cayman Islands General Registry|https://www.ciregistry.ky/`;
const REGISTER_LINKS: ReadonlyMap<string, { name: string; url: string }> = new Map(
  REGISTERS.split("\n").map((line) => {
    const [code = "", name = "", url = ""] = line.split("|");
    return [code, { name, url }];
  }),
);

/** Where to ask next: the register of the state or province when we know it, else that of the country. */
export function nationalRegister(country: string, sub: string | null = null): { name: string; url: string } | null {
  return (sub ? REGISTER_LINKS.get(sub) : undefined) ?? REGISTER_LINKS.get(country) ?? null;
}

/** States and parts of countries by ISO 3166-2 code, as far as company registers and callers name them. */
export const SUBDIVISIONS: Record<string, string> = {
  "US-AL": "Alabama", "US-AK": "Alaska", "US-AZ": "Arizona", "US-AR": "Arkansas", "US-CA": "California",
  "US-CO": "Colorado", "US-CT": "Connecticut", "US-DE": "Delaware", "US-DC": "District of Columbia",
  "US-FL": "Florida", "US-GA": "Georgia", "US-HI": "Hawaii", "US-ID": "Idaho", "US-IL": "Illinois",
  "US-IN": "Indiana", "US-IA": "Iowa", "US-KS": "Kansas", "US-KY": "Kentucky", "US-LA": "Louisiana",
  "US-ME": "Maine", "US-MD": "Maryland", "US-MA": "Massachusetts", "US-MI": "Michigan", "US-MN": "Minnesota",
  "US-MS": "Mississippi", "US-MO": "Missouri", "US-MT": "Montana", "US-NE": "Nebraska", "US-NV": "Nevada",
  "US-NH": "New Hampshire", "US-NJ": "New Jersey", "US-NM": "New Mexico", "US-NY": "New York",
  "US-NC": "North Carolina", "US-ND": "North Dakota", "US-OH": "Ohio", "US-OK": "Oklahoma", "US-OR": "Oregon",
  "US-PA": "Pennsylvania", "US-RI": "Rhode Island", "US-SC": "South Carolina", "US-SD": "South Dakota",
  "US-TN": "Tennessee", "US-TX": "Texas", "US-UT": "Utah", "US-VT": "Vermont", "US-VA": "Virginia",
  "US-WA": "Washington", "US-WV": "West Virginia", "US-WI": "Wisconsin", "US-WY": "Wyoming",
  "CA-AB": "Alberta", "CA-BC": "British Columbia", "CA-MB": "Manitoba", "CA-NB": "New Brunswick",
  "CA-NL": "Newfoundland and Labrador", "CA-NS": "Nova Scotia", "CA-NT": "Northwest Territories",
  "CA-NU": "Nunavut", "CA-ON": "Ontario", "CA-PE": "Prince Edward Island", "CA-QC": "Quebec",
  "CA-SK": "Saskatchewan", "CA-YT": "Yukon",
  "GB-ENG": "England", "GB-SCT": "Scotland", "GB-WLS": "Wales", "GB-NIR": "Northern Ireland",
  "GB-EAW": "England and Wales",
  "AE-AZ": "Abu Dhabi", "AE-DU": "Dubai",
  "AU-NSW": "New South Wales", "AU-QLD": "Queensland", "AU-SA": "South Australia", "AU-TAS": "Tasmania",
  "AU-VIC": "Victoria", "AU-WA": "Western Australia",
};
