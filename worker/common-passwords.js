// Most common leaked passwords (8+ chars, since shorter ones are already rejected), plus chapter-specific guesses.
export const COMMON_PASSWORDS = new Set(`
password password1 password12 password123 password1234 passw0rd p@ssword p@ssw0rd 12345678 123456789 1234567890
12345678910 87654321 11111111 00000000 88888888 66666666 99999999 12341234 11223344 123123123 1q2w3e4r 1q2w3e4r5t
1qaz2wsx qwertyui qwerty12 qwerty123 qwerty1234 qwertyuiop asdfghjk asdfasdf zxcvbnm1 zxcvbnmm iloveyou iloveyou1
sunshine sunshine1 princess football football1 baseball basketball superman batman123 trustno1 starwars whatever
welcome1 welcome123 letmein1 letmein123 abc12345 abcd1234 abcdefgh aa123456 a1234567 monkey123 dragon123 master123
michael1 jennifer jordan23 charlie1 shadow12 computer internet chocolate butterfly samantha jessica1 midnight
mustang1 harley12 freedom1 liverpool arsenal1 chelsea1 football12 1password changeme changeme1 secret123 admin123
administrator test1234 testtest guest123 summer2024 summer2025 summer2026 winter2025 winter2026 spring2026 fall2026
deltachi deltachi1 deltachi123 delta123 deltachi2026 deltachi2027 gators123 gogators gatorsfan gators2026 florida1
florida123 uflorida fraternity brotherhood chapter1 iloveuf go gators qazwsxedc zaq12wsx q1w2e3r4 q1w2e3r4t5
picture1 senha123 1234qwer qwer1234 asdf1234 zxcv1234 asdfghjkl lovelove loveyou1 babygirl1 iloveyou2 football2
yankees1 cowboys1 steelers eagles12 lakers24 kobe2424 michael23 money123 hello123 hellohello flower12 cookie12
`.split(/\s+/).filter(Boolean));
