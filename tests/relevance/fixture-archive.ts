// A labeled fixture archive for the relevance suite (Req 21.7): one life told in 43 memories of
// every kind, with people, aliases, places, chapters, tags and saved lessons, and 24 questions
// labeled with the memories that answer them. Some questions share words with their answers;
// others only share meaning ("the time our home was flooded"), which exercises the embeddings.
export type Kind = 'written' | 'voice' | 'photo' | 'video' | 'letter' | 'document' | 'event';

export interface FixturePerson {
  key: string;
  displayName: string;
  relationship: string;
  aliases: string[];
}
export interface FixturePlace {
  key: string;
  name: string;
  aliases: string[];
}
export interface FixtureChapter {
  title: string;
  startDate: string;
  endDate: string | null;
}
export interface FixtureMemory {
  key: string;
  kind: Kind;
  title: string;
  body: string;
  date: Record<string, unknown>;
  category: string;
  people?: string[];
  places?: string[];
  tags?: string[];
  lessons?: string[];
}
export interface FixtureQuery {
  query: string;
  relevant: string[];
  /** The memory that must come first ("first time" questions, Req 21.4). */
  first?: string;
}

const year = (y: number) => ({ precision: 'year', year: y });
const month = (y: number, m: number) => ({ precision: 'month', year: y, month: m });
const day = (y: number, m: number, d: number) => ({ precision: 'day', year: y, month: m, day: d });
const decade = (d: number) => ({ precision: 'decade', decade: d });
const undated = { precision: 'unknown' };

export const PEOPLE: FixturePerson[] = [
  { key: 'amma', displayName: 'Kamala', relationship: 'Mother', aliases: ['Amma'] },
  { key: 'appa', displayName: 'Sundaram', relationship: 'Father', aliases: ['Appa'] },
  { key: 'paati', displayName: 'Janaki Paati', relationship: 'Grandmother', aliases: ['Paati', 'Grandma Janaki'] },
  { key: 'lalitha', displayName: 'Lalitha', relationship: 'Wife', aliases: ['Lalli'] },
  { key: 'kavitha', displayName: 'Kavitha', relationship: 'Daughter', aliases: ['Kavi'] },
  { key: 'ravi', displayName: 'Ravi', relationship: 'Son', aliases: [] },
  { key: 'venkat', displayName: 'Venkat', relationship: 'Best friend', aliases: ['Venky'] },
  { key: 'iyer', displayName: 'Mr. Iyer', relationship: 'Mathematics teacher', aliases: ['Iyer Sir'] },
];

export const PLACES: FixturePlace[] = [
  { key: 'thanjavur', name: 'Thanjavur', aliases: ['Tanjore'] },
  { key: 'chennai', name: 'Chennai', aliases: ['Madras'] },
  { key: 'mumbai', name: 'Mumbai', aliases: ['Bombay'] },
  { key: 'ooty', name: 'Ooty', aliases: ['Udhagamandalam'] },
];

export const CHAPTERS: FixtureChapter[] = [
  { title: 'Childhood', startDate: '1955-01-01', endDate: '1966-12-31' },
  { title: 'School days', startDate: '1961-06-01', endDate: '1972-04-30' },
  { title: 'College', startDate: '1972-07-01', endDate: '1977-05-31' },
  { title: 'Working years', startDate: '1977-06-01', endDate: '2015-03-31' },
  { title: 'Retirement', startDate: '2015-04-01', endDate: null },
];

export const MEMORIES: FixtureMemory[] = [
  { key: 'temple_bells', kind: 'written', title: 'The temple bells of Thanjavur', body: 'Every evening the bells of the Big Temple carried across our street. Paati would stop whatever she was doing and fold her hands.', date: year(1961), category: 'heritage', people: ['paati'], places: ['thanjavur'], tags: ['temple'] },
  { key: 'paati_stories', kind: 'written', title: 'Stories on the verandah', body: 'On summer nights we lay on mats on the verandah and Paati told us tales of kings, clever crows and a ghost who was afraid of the dark.', date: decade(1960), category: 'family', people: ['paati'], tags: ['stories'] },
  { key: 'first_madras', kind: 'written', title: 'My first visit to Madras', body: 'I was nine when Appa took me on the train to Madras for my cousin’s wedding. I had never seen the sea before. I stood on the sand and cried because it was so big.', date: month(1964, 5), category: 'travel', people: ['appa'], places: ['chennai'] },
  { key: 'hostel', kind: 'written', title: 'Hostel life at Guindy', body: 'My first year at the engineering college. Venky and I shared a room with one fan that only worked when it rained.', date: year(1972), category: 'education', people: ['venkat'], places: ['chennai'], tags: ['college'] },
  { key: 'venky_wedding', kind: 'written', title: 'Back for Venky’s wedding', body: 'Venky married a girl from Mylapore and made me hold the umbrella for the whole procession.', date: year(1981), category: 'celebrations', people: ['venkat'], places: ['chennai'] },
  { key: 'cricket', kind: 'written', title: 'The cricket match we lost by one run', body: 'Our street team against the boys from the next street. I dropped the last catch and did not sleep that night.', date: year(1966), category: 'hobbies', places: ['thanjavur'], tags: ['cricket'] },
  { key: 'swimming', kind: 'written', title: 'In the temple tank', body: 'Appa held me under my stomach in the temple tank and let go without telling me. I swallowed half the tank, but by the end of the week I could swim across.', date: year(1963), category: 'achievements', people: ['appa'], places: ['thanjavur'] },
  { key: 'iyer_advice', kind: 'written', title: 'What Iyer Sir told me about mistakes', body: 'When I failed the half-yearly mathematics exam, Iyer Sir did not scold me. He said a mistake is only a lesson that has not been learned yet: find out why, and you will never repeat it.', date: year(1969), category: 'lessons', people: ['iyer'], lessons: ['A mistake is only a lesson that has not been learned yet.'] },
  { key: 'class_photo', kind: 'photo', title: 'Class photo, Kalyanasundaram High School', body: 'Standard ten. Iyer Sir is in the middle of the front row. I am third from the left in the back, the tallest boy.', date: year(1971), category: 'education', people: ['iyer'], places: ['thanjavur'], tags: ['school'] },
  { key: 'school_prize', kind: 'photo', title: 'Receiving the mathematics prize', body: 'The headmaster gave me a fountain pen for coming first in mathematics. Appa took this photograph with a borrowed camera.', date: month(1972, 3), category: 'achievements', people: ['appa'], tags: ['school'] },
  { key: 'college_fest', kind: 'photo', title: 'Tea stall at the cultural festival', body: 'Venky and I ran the tea stall at the college cultural festival and made forty rupees.', date: year(1975), category: 'education', people: ['venkat'], places: ['chennai'], tags: ['college'] },
  { key: 'first_job', kind: 'written', title: 'My appointment at the steel works', body: 'The appointment letter arrived in June. I was to be a junior engineer at three hundred and fifty rupees a month.', date: month(1977, 6), category: 'work', places: ['mumbai'], tags: ['work'] },
  { key: 'bombay_arrival', kind: 'event', title: 'Arriving at Victoria Terminus', body: 'I came with one tin trunk and an address on a piece of paper. The city was so loud I could not sleep for a week.', date: month(1977, 6), category: 'work', places: ['mumbai'] },
  { key: 'first_salary', kind: 'written', title: 'What I bought with my first salary', body: 'A sari for Amma, a wristwatch for Appa, and for myself a radio that I kept for thirty years.', date: month(1977, 7), category: 'work', people: ['amma', 'appa'], places: ['mumbai'], tags: ['work'] },
  { key: 'foreman', kind: 'written', title: 'The foreman who taught me to listen', body: 'Mr. D’Souza, the old foreman, told me the machine will tell you what is wrong if you stop talking and listen. He was right about machines and about people.', date: year(1978), category: 'lessons', places: ['mumbai'], lessons: ['Stop talking and listen; the machine will tell you what is wrong.'] },
  { key: 'wedding', kind: 'event', title: 'Our wedding', body: 'Lalitha and I were married in the hottest May anyone remembered. The nadaswaram players fainted, and we laughed about it for forty years.', date: day(1982, 5, 14), category: 'celebrations', people: ['lalitha', 'amma', 'appa'], places: ['thanjavur'], tags: ['wedding'] },
  { key: 'wedding_photo', kind: 'photo', title: 'On the temple steps after the wedding', body: 'Lalitha in her red silk sari, and me trying not to blink.', date: day(1982, 5, 14), category: 'celebrations', people: ['lalitha'], places: ['thanjavur'], tags: ['wedding'] },
  { key: 'kavitha_born', kind: 'event', title: 'Kavitha arrives', body: 'Our daughter came at four in the morning during a power cut. The nurse held a torch while the doctor worked.', date: day(1984, 9, 2), category: 'family', people: ['kavitha', 'lalitha'], places: ['mumbai'] },
  { key: 'flood', kind: 'written', title: 'The night the water came in', body: 'The drains overflowed in the monsoon and the water rose to our knees inside the flat. We carried Kavitha and the rice sacks up to the neighbours on the third floor.', date: year(1985), category: 'challenges', people: ['kavitha', 'lalitha'], places: ['mumbai'] },
  { key: 'ooty_trip', kind: 'written', title: 'Holiday in the Nilgiris', body: 'We took the little blue toy train up the mountains. Kavitha wore three sweaters and still said she was cold. The tea gardens smelled of rain.', date: month(1990, 5), category: 'travel', people: ['kavitha', 'lalitha'], places: ['ooty'], tags: ['holiday'] },
  { key: 'ooty_video', kind: 'video', title: 'Home video of the toy train', body: 'Lalitha filmed the train going round the bend near Coonoor, with Kavitha waving out of the window.', date: month(1990, 5), category: 'travel', people: ['kavitha'], places: ['ooty'], tags: ['holiday'] },
  { key: 'ooty_photo', kind: 'photo', title: 'Kavitha at the botanical garden', body: 'In a red cap, holding a fern taller than herself.', date: month(1990, 5), category: 'travel', people: ['kavitha'], places: ['ooty'], tags: ['holiday'] },
  { key: 'diwali_video', kind: 'video', title: 'Sparklers on the balcony', body: 'The first time we used the new video camera: Kavitha and Ravi lighting sparklers for Diwali.', date: year(1993), category: 'celebrations', people: ['kavitha', 'ravi'], places: ['mumbai'], tags: ['diwali'] },
  { key: 'ravi_school', kind: 'written', title: 'Ravi’s first day at school', body: 'Ravi held the gate and refused to let go. The teacher gave him a biscuit and he forgot to cry.', date: month(1993, 6), category: 'family', people: ['ravi'] },
  { key: 'rasam', kind: 'written', title: 'Tomato rasam, the old way', body: 'Crush two tomatoes by hand, never cut them. A pinch of asafoetida in hot ghee, and take it off the fire the moment it froths. This is how Amma made it.', date: undated, category: 'heritage', people: ['amma'], tags: ['recipes'] },
  { key: 'murukku', kind: 'written', title: 'Murukku for Deepavali', body: 'Paati made murukku in a brass press, two hundred at a time, and gave every neighbour a tin.', date: decade(1960), category: 'heritage', people: ['paati'], tags: ['recipes'] },
  { key: 'appa_cassette', kind: 'voice', title: 'Appa singing on the cassette', body: 'A tape Appa made, singing an old film song badly and laughing in the middle.', date: year(1979), category: 'family', people: ['appa'], tags: ['music'] },
  { key: 'voicemail', kind: 'voice', title: 'Amma’s last voicemail', body: 'Kanna, call me when you reach. Eat properly. Her last message, saved on my phone.', date: year(2009), category: 'family', people: ['amma'] },
  { key: 'radio', kind: 'voice', title: 'Sunday radio programme on tape', body: 'I taped my favourite Sunday programme of old songs, with the presenter’s voice in between.', date: decade(1990), category: 'hobbies', tags: ['music'] },
  { key: 'kavitha_song', kind: 'voice', title: 'Kavitha practising her song', body: 'Kavitha practising for the school annual day, stopping every few lines to ask if she was in tune.', date: year(1996), category: 'family', people: ['kavitha'], tags: ['music'] },
  { key: 'venky_letter', kind: 'letter', title: 'Letter from Venky in America', body: 'Dear Anand, the snow here is not like the pictures. It is grey and it gets into your socks. Write to me about everything at home.', date: year(1986), category: 'friends', people: ['venkat'] },
  { key: 'appa_letter', kind: 'letter', title: 'Appa’s letter when I left home', body: 'Be honest in small things, and big things will take care of themselves. Write every Sunday.', date: year(1977), category: 'lessons', people: ['appa'], lessons: ['Be honest in small things, and big things will take care of themselves.'] },
  { key: 'scooter', kind: 'written', title: 'Our first scooter', body: 'A blue Bajaj that carried all four of us: Lalitha behind me, Kavitha standing in front, Ravi on Lalitha’s lap.', date: year(1991), category: 'family', people: ['lalitha', 'kavitha', 'ravi'], places: ['mumbai'] },
  { key: 'kavitha_wedding', kind: 'event', title: 'Kavitha’s wedding', body: 'She wore Lalitha’s silk sari, and I cried more than anyone.', date: day(2010, 1, 24), category: 'celebrations', people: ['kavitha', 'lalitha'], places: ['chennai'], tags: ['wedding'] },
  { key: 'retirement', kind: 'event', title: 'My last day at the works', body: 'After thirty-eight years they gave me a clock, which I thought was funny, because now I had nowhere to be.', date: day(2015, 3, 31), category: 'work', places: ['mumbai'] },
  { key: 'return_home', kind: 'written', title: 'Back to the old street', body: 'We sold the flat and went back to Thanjavur, to the street where I grew up. The temple bells sounded exactly the same.', date: year(2015), category: 'home', people: ['lalitha'], places: ['thanjavur'] },
  { key: 'grandson', kind: 'event', title: 'Meeting my grandson Arjun', body: 'Kavitha put him in my arms and he held my finger as if he already knew me.', date: day(2012, 7, 15), category: 'family', people: ['kavitha'] },
  { key: 'drumstick', kind: 'written', title: 'The drumstick tree in the backyard', body: 'Lalitha planted it the year we came back. Now the whole street takes drumsticks from it.', date: undated, category: 'home', people: ['lalitha'] },
  { key: 'hospital', kind: 'written', title: 'A week at the heart hospital', body: 'My heart gave trouble and I spent a week on a ward. Kavitha flew in and slept on a chair beside my bed every night.', date: year(2018), category: 'challenges', people: ['kavitha'] },
  { key: 'kite_arjun', kind: 'written', title: 'Teaching Arjun to fly a kite', body: 'On the terrace, the way Appa taught me. The kite went up on the third try and Arjun screamed so loudly the neighbours came out.', date: year(2020), category: 'family' },
  { key: 'lockdown', kind: 'written', title: 'Card games on video calls', body: 'During the lockdown we played cards every evening with Kavitha’s family on the phone, and lost every game to Arjun.', date: year(2020), category: 'challenges', people: ['kavitha'] },
  { key: 'delhi', kind: 'written', title: 'Train to Delhi for the conference', body: 'My paper on furnace linings was accepted. I had never been north of Bhopal; the cold in December surprised me.', date: year(1998), category: 'work' },
  { key: 'own_flat', kind: 'event', title: 'We bought our own flat', body: 'After twenty years of renting, two bedrooms in Chembur and a balcony for Lalitha’s plants.', date: month(1998, 11), category: 'home', people: ['lalitha'], places: ['mumbai'] },
];

export const QUERIES: FixtureQuery[] = [
  { query: 'When did I visit Chennai for the first time?', relevant: ['first_madras'], first: 'first_madras' },
  { query: 'memories with Paati', relevant: ['temple_bells', 'paati_stories', 'murukku'] },
  { query: 'photographs from my school days', relevant: ['class_photo', 'school_prize'] },
  { query: 'What happened in 1998?', relevant: ['delhi', 'own_flat'] },
  { query: 'recordings from the 1990s', relevant: ['radio', 'kavitha_song'] },
  { query: 'What life lessons did I save?', relevant: ['iyer_advice', 'foreman', 'appa_letter'] },
  { query: 'the time our home was flooded', relevant: ['flood'] },
  { query: 'our trip to the hills', relevant: ['ooty_trip', 'ooty_video', 'ooty_photo'] },
  { query: 'Amma’s cooking', relevant: ['rasam'] },
  { query: 'family recipes', relevant: ['rasam', 'murukku'] },
  { query: 'letters from Venky', relevant: ['venky_letter'] },
  { query: 'learning to swim', relevant: ['swimming'] },
  { query: 'the cricket match', relevant: ['cricket'] },
  { query: 'our wedding', relevant: ['wedding', 'wedding_photo'] },
  { query: 'my first job in Bombay', relevant: ['first_job', 'bombay_arrival', 'first_salary'] },
  { query: 'videos of Diwali', relevant: ['diwali_video'] },
  { query: 'what Iyer Sir said about mistakes', relevant: ['iyer_advice'] },
  { query: 'when I was ill', relevant: ['hospital'] },
  { query: 'moving to a new city', relevant: ['bombay_arrival', 'return_home'] },
  { query: 'the birth of my daughter', relevant: ['kavitha_born'] },
  { query: 'grandmother’s stories', relevant: ['paati_stories'] },
  { query: 'Ooty toy trian', relevant: ['ooty_trip', 'ooty_video'] },
  { query: 'our first scooter', relevant: ['scooter'] },
  { query: 'teaching my grandson', relevant: ['kite_arjun'] },
];

/** Questions this archive can't answer: nothing should pass the relevance gate (Req 23.3). */
export const UNRELATED: string[] = ['quantum chromodynamics', 'my pet iguana', 'basketball championship trophy'];
