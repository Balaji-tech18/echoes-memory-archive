// The sample archive (Req 48.1–48.2, 48.5). Every item is fictional and labeled "Sample content".
// Media files in scripts/demo-assets/ were made for the demo (see SOURCES.md there): illustrations
// drawn as SVG and rendered to JPEG, a PDF built with pdfkit, and recordings spoken by Windows'
// built-in speech synthesizer. Sample transcripts are typed sample text, never presented as the
// output of transcription or AI (Req 48.5).
import type { Category, HighlightKind, MemoryKind, OriginalMedium } from '#shared/vocab.ts';
import type { MemoryDateInput } from '#shared/memory-date.ts';

export interface SamplePerson {
  key: string;
  displayName: string;
  relationship: string;
  aliases: string[];
  description: string;
}

export interface SampleMemory {
  key: string;
  kind: MemoryKind;
  title: string;
  body: string;
  category: Category;
  originalMedium: OriginalMedium | null;
  date: MemoryDateInput;
  chapter?: string;
  people: string[];
  places: string[];
  tags: string[];
  media?: { file: string; mediaType: 'image' | 'audio' | 'video' | 'document'; caption?: string; altText?: string; mimeType: string };
  transcript?: string;
  story?: string;
  highlights?: { kind: HighlightKind; text: string; evidence?: string }[];
}

export const SAMPLE_PEOPLE: SamplePerson[] = [
  { key: 'ravi', displayName: 'Grandpa Ravi', relationship: 'Grandfather', aliases: ['Thatha', 'Ravi'], description: 'My mother’s father. A railway clerk who loved kites, crosswords and filter coffee.' },
  { key: 'lakshmi', displayName: 'Lakshmi', relationship: 'Mother', aliases: ['Amma'], description: 'My mother. She drew a kolam outside our door every morning for forty years.' },
  { key: 'arun', displayName: 'Arun', relationship: 'Brother', aliases: [], description: 'My younger brother, the family photographer.' },
  { key: 'sarah', displayName: 'Sarah Thomas', relationship: 'Best friend', aliases: ['Sarah'], description: 'We met on the first day of college and have written letters ever since.' },
  { key: 'joseph', displayName: 'Mr. Joseph', relationship: 'Teacher', aliases: ['Joseph Sir'], description: 'My English teacher at St. Mary’s, who made me read everything.' },
];

export const SAMPLE_PLACES = [
  { key: 'madurai', name: 'Madurai', aliases: [], description: 'The town where I was born.' },
  { key: 'chennai', name: 'Chennai', aliases: ['Madras'], description: 'Where Thatha lived, by the sea.' },
  { key: 'bangalore', name: 'Bangalore', aliases: ['Bengaluru'], description: 'Where I moved for my first job.' },
];

export const SAMPLE_CHAPTERS = [
  { key: 'childhood', title: 'Childhood', startDate: '1958-01-01', endDate: '1963-12-31', color: 'amber' as const, description: 'Madurai, Amma’s kitchen and summers in Madras.' },
  { key: 'school', title: 'School days', startDate: '1964-01-01', endDate: '1975-12-31', color: 'sage' as const, description: 'St. Mary’s School and Mr. Joseph’s English class.' },
  { key: 'college', title: 'College', startDate: '1976-01-01', endDate: '1980-05-31', color: 'slate' as const, description: 'Library evenings and meeting Sarah.' },
  { key: 'first-job', title: 'First job', startDate: '1980-06-01', endDate: '1984-12-31', color: 'rose' as const, description: 'A new city and a new desk in Bangalore.' },
];

const KITE_TRANSCRIPT = `This is about Thatha and the kites. Every summer when I was small, maybe seven or eight, Amma sent me to Madras to stay with Thatha. In the evenings we walked to Marina Beach with a kite he made himself from newspaper and bamboo sticks. He always said, "Let the string go slowly. If you pull too hard, the wind takes it from you." I didn't understand it then. I think I understand it now. The sea was very loud and the sand was warm, and I was so happy when the kite went up above everybody else's.`;

const KITE_STORY = `Every summer when I was small, maybe seven or eight, Amma sent me to Madras to stay with Thatha.

In the evenings we walked to Marina Beach with a kite he made himself from newspaper and bamboo sticks. He always said, "Let the string go slowly. If you pull too hard, the wind takes it from you." I didn't understand it then. I think I understand it now.

The sea was very loud and the sand was warm, and I was so happy when the kite went up above everybody else's.`;

const MACHINE_TRANSCRIPT = `Hello kanna, it's Amma. You are not at home again. I wanted to say the rasam powder is in the steel box on the second shelf, the one with the blue lid. And call Arun, it is his birthday on Sunday, don't forget. Eat properly. Okay. Bye bye.`;

export const SAMPLE_MEMORIES: SampleMemory[] = [
  {
    key: 'temple-street',
    kind: 'written',
    title: 'The house on Temple Street',
    body: `Our house in Madurai had a red oxide floor that stayed cool even in May. The front room had a swing hung from the ceiling with iron chains, and I was allowed to sit on it only after my homework was done.\n\nAmma drew a kolam on the doorstep every morning before the milkman came. By the time I woke up, the rice-flour lines were already there, perfect, as if they had grown overnight.`,
    category: 'home',
    originalMedium: 'born_digital',
    date: { precision: 'year', year: 1963, approximate: true, note: 'the year before I started school' },
    chapter: 'childhood',
    people: ['lakshmi'],
    places: ['madurai'],
    tags: ['home', 'childhood'],
  },
  {
    key: 'kites',
    kind: 'voice',
    title: 'Flying kites with Thatha on Marina Beach',
    body: '',
    category: 'family',
    originalMedium: 'cassette',
    date: { precision: 'decade', decade: 1960, approximate: true, note: 'summers when I was seven or eight' },
    people: ['ravi', 'lakshmi'],
    places: ['chennai'],
    tags: ['kites', 'beach', 'summer'],
    media: { file: 'kites-voice.wav', mediaType: 'audio', mimeType: 'audio/wav', caption: 'Sample recording made with a synthetic voice.' },
    transcript: KITE_TRANSCRIPT,
    story: KITE_STORY,
    highlights: [
      { kind: 'lesson', text: 'Let the string go slowly. If you pull too hard, the wind takes it from you.', evidence: 'Let the string go slowly. If you pull too hard, the wind takes it from you.' },
      { kind: 'emotion', text: 'Happy when the kite flew highest', evidence: 'I was so happy when the kite went up above everybody else\'s' },
    ],
  },
  {
    key: 'class-photo',
    kind: 'photo',
    title: 'Class photo, St. Mary’s School',
    body: 'Mr. Joseph stands at the end of the back row. I am in the second row, the one with two plaits, trying not to laugh.',
    category: 'education',
    originalMedium: 'photo_print',
    date: { precision: 'year', year: 1970 },
    chapter: 'school',
    people: ['joseph'],
    places: ['madurai'],
    tags: ['school', 'class photo'],
    media: { file: 'class-photo.jpg', mediaType: 'image', mimeType: 'image/jpeg', caption: 'Standard VI, 1970 (sample illustration).', altText: 'An illustrated sepia class photograph: three rows of children in uniform with a teacher standing at the end of the back row.' },
  },
  {
    key: 'kolam',
    kind: 'photo',
    title: 'Amma’s kolam for Pongal',
    body: 'Every Pongal Amma made the biggest kolam on the street, with a pot of rice boiling over drawn in the middle.',
    category: 'heritage',
    originalMedium: 'photo_print',
    date: { precision: 'month', year: 1968, month: 1 },
    chapter: 'school',
    people: ['lakshmi', 'arun'],
    places: ['madurai'],
    tags: ['pongal', 'kolam', 'festival'],
    media: { file: 'kolam.jpg', mediaType: 'image', mimeType: 'image/jpeg', caption: 'Pongal, January 1968 (sample illustration).', altText: 'An illustrated kolam: white dotted rice-flour patterns of loops and petals on a dark doorstep.' },
  },
  {
    key: 'bicycle',
    kind: 'photo',
    title: 'Thatha’s black bicycle',
    body: 'He rode it to the railway office every day for thirty years and polished it every Sunday.',
    category: 'family',
    originalMedium: 'polaroid',
    date: { precision: 'decade', decade: 1960, approximate: true },
    people: ['ravi'],
    places: ['chennai'],
    tags: ['bicycle'],
    media: { file: 'bicycle.jpg', mediaType: 'image', mimeType: 'image/jpeg', caption: 'Sample illustration.', altText: 'An illustration of an old black bicycle leaning against a pale yellow wall.' },
  },
  {
    key: 'library',
    kind: 'written',
    title: 'The college library at closing time',
    body: `The librarian rang a small brass bell at eight o'clock, and Sarah and I always pretended not to hear it. We read in the last row by the window, where the ceiling fan was slowest.\n\nThat is where Sarah told me she wanted to be a doctor, and I said I wanted to work with numbers. We were both a little surprised by ourselves.`,
    category: 'education',
    originalMedium: 'journal',
    date: { precision: 'year', year: 1978 },
    chapter: 'college',
    people: ['sarah'],
    places: ['chennai'],
    tags: ['college', 'library', 'friendship'],
  },
  {
    key: 'sarah-letter',
    kind: 'letter',
    title: 'Letter from Sarah after graduation',
    body: `Dear Meera,\n\nThe hostel is so quiet without you. I keep walking to the library at seven and then remembering. Write to me about Bangalore, every detail — what the office looks like, what you eat, whether it is really cold in the evenings.\n\nPromise me we will not become people who only send New Year cards.\n\nWith love,\nSarah`,
    category: 'friends',
    originalMedium: 'handwritten_letter',
    date: { precision: 'month', year: 1980, month: 6 },
    chapter: 'college',
    people: ['sarah'],
    places: [],
    tags: ['letters', 'friendship'],
    media: { file: 'sarah-letter.jpg', mediaType: 'image', mimeType: 'image/jpeg', caption: 'First page of the letter (sample illustration).', altText: 'An illustrated handwritten letter on lined, yellowed paper.' },
  },
  {
    key: 'appointment',
    kind: 'document',
    title: 'My first appointment letter',
    body: 'The letter that made it real. I read it on the bus home four times.',
    category: 'work',
    originalMedium: 'other',
    date: { precision: 'day', year: 1980, month: 7, day: 14 },
    chapter: 'first-job',
    people: [],
    places: ['bangalore'],
    tags: ['first job', 'work'],
    media: { file: 'appointment-letter.pdf', mediaType: 'document', mimeType: 'application/pdf', caption: 'Sample document made for the demo.' },
  },
  {
    key: 'move-bangalore',
    kind: 'event',
    title: 'Moving to Bangalore for my first job',
    body: 'I took the night train with one steel trunk and a tiffin box Amma packed for three days.',
    category: 'work',
    originalMedium: null,
    date: { precision: 'day', year: 1980, month: 8, day: 1 },
    chapter: 'first-job',
    people: ['lakshmi'],
    places: ['bangalore'],
    tags: ['first job', 'travel'],
  },
  {
    key: 'first-boss',
    kind: 'written',
    title: 'What my first boss taught me',
    body: `Mr. Rao checked every ledger I made in the first month and never said a word. In the second month he called me in and said, "Your numbers are right. Now make them easy to read." I have tried to do that with everything since — letters, reports, even recipes.`,
    category: 'lessons',
    originalMedium: 'born_digital',
    date: { precision: 'year', year: 1981 },
    chapter: 'first-job',
    people: [],
    places: ['bangalore'],
    tags: ['work', 'advice'],
    highlights: [{ kind: 'lesson', text: 'Your numbers are right. Now make them easy to read.', evidence: 'Your numbers are right. Now make them easy to read.' }],
  },
  {
    key: 'arun-wedding',
    kind: 'event',
    title: 'Arun’s wedding',
    body: 'Arun took so many photographs at everyone else’s weddings that nobody remembered to take any at his own until the very end.',
    category: 'celebrations',
    originalMedium: null,
    date: { precision: 'day', year: 1988, month: 2, day: 12 },
    people: ['arun', 'lakshmi'],
    places: ['madurai'],
    tags: ['wedding', 'family'],
  },
  {
    key: 'diwali-video',
    kind: 'video',
    title: 'Home movie: Diwali lamps',
    body: 'Arun filmed the row of lamps on the balcony. The clip is silent; you can see the flames move in the wind.',
    category: 'celebrations',
    originalMedium: 'home_video',
    date: { precision: 'year', year: 1992, approximate: true },
    people: ['arun'],
    places: ['bangalore'],
    tags: ['diwali', 'festival'],
    media: { file: 'diwali-lamps.webm', mediaType: 'video', mimeType: 'video/webm', caption: 'Sample animation made for the demo.' },
  },
  {
    key: 'answering-machine',
    kind: 'voice',
    title: 'Answering machine message from Amma',
    body: 'I kept this tape for years. She always called on Sunday mornings.',
    category: 'family',
    originalMedium: 'answering_machine',
    date: { precision: 'year', year: 1996, approximate: true },
    people: ['lakshmi', 'arun'],
    places: [],
    tags: ['amma', 'phone'],
    media: { file: 'amma-answering-machine.wav', mediaType: 'audio', mimeType: 'audio/wav', caption: 'Sample recording made with a synthetic voice.' },
    transcript: MACHINE_TRANSCRIPT,
  },
  {
    key: 'rasam',
    kind: 'written',
    title: 'Amma’s rasam, the way she made it',
    body: 'Tamarind the size of a lime, soaked in warm water. One tomato, crushed with your hand, not cut. Rasam powder from the steel box with the blue lid. Never let it boil hard — "rasam should only smile," she said.',
    category: 'heritage',
    originalMedium: 'other',
    date: { precision: 'unknown' },
    people: ['lakshmi'],
    places: [],
    tags: ['recipe', 'amma'],
    highlights: [{ kind: 'quote', text: '“Rasam should only smile.”', evidence: 'rasam should only smile' }],
  },
];

export const SAMPLE_STORYBOOK = {
  title: 'My Childhood',
  subtitle: 'Madurai and Madras, 1958–1975',
  dedication: 'For Arun’s grandchildren, so they know where the kites came from.',
  introduction: 'These are the memories I saved from my earliest years: the house on Temple Street, Amma’s kolams, and the summers by the sea with Thatha.',
  template: 'my_childhood' as const,
  memories: ['temple-street', 'kites', 'bicycle', 'kolam', 'class-photo'],
  quotes: { kites: 'Let the string go slowly. If you pull too hard, the wind takes it from you.' } as Record<string, string>,
};
