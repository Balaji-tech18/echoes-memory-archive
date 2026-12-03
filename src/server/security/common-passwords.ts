// Common passwords that meet the 12-character minimum (Req 1.2). Shorter ones are already rejected
// by length. Compiled from widely published breach-frequency lists; lowercase, compared after
// removing spaces, dashes, dots and underscores. Repeated characters and keyboard or alphabet
// sequences are rejected by rule in passwords.ts.
export const COMMON_PASSWORDS: ReadonlySet<string> = new Set([
  '123456789012', '1234567890123', '12345678901234', '123456123456', '123123123123', '111111111111', '000000000000',
  '112233445566', '121212121212', '123321123321', '147258369147', '987654321987', '789456123789', '159753159753',
  'password1234', 'password12345', 'password123456', 'password1234!', 'password123!', 'passwordpassword', 'password0000',
  'password2024', 'password2025', 'password2026', 'mypassword123', 'mypassword1234', 'newpassword123', 'changeme1234',
  'qwertyuiop12', 'qwertyuiop123', 'qwerty123456', 'qwertyqwerty', 'qwertyuiopasdf', 'asdfghjkl123', 'asdfasdfasdf',
  'zxcvbnm12345', 'qazwsxedcrfv', '1qaz2wsx3edc', '1q2w3e4r5t6y', 'q1w2e3r4t5y6', 'zaq12wsxcde3', 'qweasdzxc123',
  'iloveyou1234', 'iloveyou123456', 'iloveyouforever', 'iloveyoubaby', 'iloveyousomuch', 'iloveyoumom', 'loveyouforever',
  'welcome12345', 'welcome123456', 'welcometoechoes', 'letmein12345', 'letmeinplease', 'trustno1trustno1',
  'administrator', 'administrator1', 'admin1234567', 'adminadmin123', 'superman1234', 'batman123456', 'spiderman123',
  'football1234', 'baseball1234', 'basketball12', 'soccer123456', 'princess1234', 'sunshine1234', 'starwars1234',
  'monkey123456', 'dragon123456', 'shadow123456', 'master123456', 'michael12345', 'jennifer1234', 'jordan232323',
  'abcdefghijkl', 'abcd12345678', 'abc123456789', 'abcabcabcabc', 'a1b2c3d4e5f6', 'aaaaaaaaaaaa', 'thequickbrownfox',
  'correcthorsebatterystaple', 'onetwothreefour', 'helloworld123', 'hellohello123', 'goodmorning123', 'happybirthday',
  'christmas2025', 'christmas2026', 'summer123456', 'winter123456', 'autumn123456', 'spring123456', 'january12345',
  'computer1234', 'internet1234', 'whatever1234', 'nothing12345', 'secret123456', 'secretpassword', 'mysecret1234',
  'family123456', 'myfamily1234', 'grandma12345', 'grandpa12345', 'memories1234', 'mymemories123', 'echoes123456',
  'echoespassword', 'letmein123456', 'passw0rd1234', 'p@ssword1234', 'p@ssw0rd1234', 'pa55word1234', 'iamthebest123',
]);
