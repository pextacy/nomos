/** Common given names and surnames, for people whom no list means. Put together at random, so nobody in particular. */
export const ORDINARY: Record<string, { first: string[]; last: string[]; surnameFirst?: boolean }> = {
  English: {
    first: ["James", "Mary", "Robert", "Emma", "Daniel", "Olivia", "Thomas", "Grace", "Andrew", "Hannah"],
    last: ["Smith", "Taylor", "Walker", "Bennett", "Clarke", "Hughes", "Turner", "Cooper", "Morgan", "Foster"],
  },
  German: {
    first: ["Hans", "Anna", "Stefan", "Julia", "Markus", "Katharina", "Jürgen", "Sabine", "Tobias", "Petra"],
    last: ["Müller", "Schmidt", "Schneider", "Fischer", "Weber", "Wagner", "Becker", "Hoffmann", "Schäfer", "Krüger"],
  },
  French: {
    first: ["Pierre", "Camille", "Jean", "Sophie", "Luc", "Élodie", "Antoine", "Claire", "François", "Manon"],
    last: ["Martin", "Bernard", "Dubois", "Moreau", "Laurent", "Lefèvre", "Girard", "Fournier", "Mercier", "Chevalier"],
  },
  Spanish: {
    first: ["Carlos", "María", "Javier", "Lucía", "Miguel", "Carmen", "Alejandro", "Elena", "Diego", "Pilar"],
    last: ["García", "Fernández", "López", "Martínez", "Sánchez", "Romero", "Navarro", "Ortega", "Castillo", "Morales"],
  },
  Italian: {
    first: ["Marco", "Giulia", "Luca", "Chiara", "Paolo", "Francesca", "Matteo", "Silvia", "Andrea", "Elisa"],
    last: ["Rossi", "Russo", "Ferrari", "Bianchi", "Romano", "Colombo", "Ricci", "Marino", "Greco", "Conti"],
  },
  Polish: {
    first: ["Jan", "Agnieszka", "Piotr", "Katarzyna", "Tomasz", "Magdalena", "Paweł", "Ewa", "Krzysztof", "Joanna"],
    last: ["Kowalski", "Nowak", "Wiśniewski", "Wójcik", "Kamiński", "Lewandowski", "Zieliński", "Szymański", "Woźniak", "Dąbrowski"],
  },
  Turkish: {
    first: ["Mehmet", "Ayşe", "Mustafa", "Zeynep", "Emre", "Elif", "Hüseyin", "Fatma", "Burak", "Selin"],
    last: ["Yılmaz", "Kaya", "Demir", "Çelik", "Şahin", "Yıldız", "Aydın", "Öztürk", "Arslan", "Koç"],
  },
  Russian: {
    first: ["Ivan", "Olga", "Sergey", "Natalia", "Dmitry", "Elena", "Alexander", "Tatiana", "Mikhail", "Irina"],
    last: ["Ivanov", "Smirnov", "Kuznetsov", "Popov", "Vasiliev", "Sokolov", "Mikhailov", "Fedorov", "Morozov", "Volkov"],
  },
  "Russian, Cyrillic": {
    first: ["Иван", "Сергей", "Дмитрий", "Александр", "Михаил", "Андрей", "Николай", "Павел", "Алексей", "Максим"],
    last: ["Смирнов", "Кузнецов", "Попов", "Васильев", "Соколов", "Новиков", "Фёдоров", "Морозов", "Волков", "Лебедев"],
  },
  Arabic: {
    first: ["Mohammed", "Fatima", "Ahmed", "Layla", "Omar", "Aisha", "Khaled", "Noor", "Youssef", "Mariam"],
    last: ["Al Shammari", "Haddad", "Mansour", "Al Otaibi", "Farouk", "Khoury", "Nasser", "Al Harbi", "Saleh", "Aziz"],
  },
  "South Asian": {
    first: ["Rahul", "Priya", "Amit", "Ananya", "Imran", "Sana", "Vikram", "Deepa", "Arjun", "Neha"],
    last: ["Sharma", "Patel", "Singh", "Gupta", "Khan", "Iyer", "Ahmed", "Reddy", "Malik", "Mehta"],
  },
  Chinese: {
    first: ["Wei", "Fang", "Min", "Jing", "Lei", "Xiaoming", "Yan", "Haoran", "Mei", "Zihan"],
    last: ["Wang", "Li", "Zhang", "Liu", "Chen", "Yang", "Zhao", "Huang", "Zhou", "Wu"],
    surnameFirst: true,
  },
  Korean: {
    first: ["Min-jun", "Seo-yeon", "Ji-hoon", "Ha-eun", "Dong-hyun", "Soo-jin", "Hyun-woo", "Yu-na", "Sung-min", "Eun-ji"],
    last: ["Kim", "Lee", "Park", "Choi", "Jung", "Kang", "Cho", "Yoon", "Jang", "Lim"],
    surnameFirst: true,
  },
};

/** Invented businesses: a made-up word, a trade and a legal form. */
export const TRADES = {
  words: ["Pellworth", "Brindlemoor", "Kvartzel", "Tavorin", "Lunaresco", "Oakmarrow", "Zelvenia", "Marisolva", "Hartquill", "Norvanta", "Silberau", "Çamlıbel"],
  trades: ["Trading", "Shipping", "Foods", "Textile", "Engineering", "Logistics", "Consulting", "Pharma", "Construction", "Electronics"],
  forms: ["Ltd", "GmbH", "LLC", "S.A.", "Inc.", "A.Ş.", "S.r.l.", "B.V."],
};
