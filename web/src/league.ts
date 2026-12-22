import { catalog, type Role } from "./champions.ts";

export const DATA_DRAGON = "16.24.1";

const TABLE = `
Aatrox|Aatrox|TOP
Ahri|Ahri|MID
Akali|Akali|MID TOP
Akshan|Akshan|MID BOT
Alistar|Alistar|SUP
Ambessa|Ambessa|TOP JNG
Amumu|Amumu|JNG SUP
Anivia|Anivia|MID
Annie|Annie|MID SUP
Aphelios|Aphelios|BOT
Ashe|Ashe|BOT SUP
AurelionSol|Aurelion Sol|MID
Aurora|Aurora|MID TOP
Azir|Azir|MID
Bard|Bard|SUP
Belveth|Bel'Veth|JNG
Blitzcrank|Blitzcrank|SUP
Brand|Brand|SUP MID JNG
Braum|Braum|SUP
Briar|Briar|JNG
Caitlyn|Caitlyn|BOT
Camille|Camille|TOP SUP
Cassiopeia|Cassiopeia|MID TOP BOT
Chogath|Cho'Gath|TOP MID
Corki|Corki|MID BOT
Darius|Darius|TOP
Diana|Diana|JNG MID
DrMundo|Dr. Mundo|TOP JNG
Draven|Draven|BOT
Ekko|Ekko|JNG MID
Elise|Elise|JNG SUP
Evelynn|Evelynn|JNG
Ezreal|Ezreal|BOT
Fiddlesticks|Fiddlesticks|JNG SUP
Fiora|Fiora|TOP
Fizz|Fizz|MID
Galio|Galio|MID SUP
Gangplank|Gangplank|TOP MID
Garen|Garen|TOP
Gnar|Gnar|TOP
Gragas|Gragas|TOP JNG SUP
Graves|Graves|JNG TOP
Gwen|Gwen|TOP JNG
Hecarim|Hecarim|JNG
Heimerdinger|Heimerdinger|TOP SUP MID
Hwei|Hwei|MID SUP
Illaoi|Illaoi|TOP
Irelia|Irelia|TOP MID
Ivern|Ivern|JNG SUP
Janna|Janna|SUP
JarvanIV|Jarvan IV|JNG TOP
Jax|Jax|TOP JNG
Jayce|Jayce|TOP MID
Jhin|Jhin|BOT
Jinx|Jinx|BOT
KSante|K'Sante|TOP
Kaisa|Kai'Sa|BOT
Kalista|Kalista|BOT TOP
Karma|Karma|SUP MID
Karthus|Karthus|JNG BOT
Kassadin|Kassadin|MID
Katarina|Katarina|MID
Kayle|Kayle|TOP
Kayn|Kayn|JNG
Kennen|Kennen|TOP
Khazix|Kha'Zix|JNG
Kindred|Kindred|JNG
Kled|Kled|TOP
KogMaw|Kog'Maw|BOT
Leblanc|LeBlanc|MID SUP
LeeSin|Lee Sin|JNG TOP
Leona|Leona|SUP
Lillia|Lillia|JNG TOP
Lissandra|Lissandra|MID
Locke|Locke|MID TOP
Lucian|Lucian|BOT MID
Lulu|Lulu|SUP
Lux|Lux|SUP MID
Malphite|Malphite|TOP SUP MID
Malzahar|Malzahar|MID
Maokai|Maokai|SUP JNG TOP
MasterYi|Master Yi|JNG
Mel|Mel|MID SUP BOT
Milio|Milio|SUP
MissFortune|Miss Fortune|BOT SUP
Mordekaiser|Mordekaiser|TOP
Morgana|Morgana|SUP MID
Naafiri|Naafiri|JNG MID
Nami|Nami|SUP
Nasus|Nasus|TOP
Nautilus|Nautilus|SUP
Neeko|Neeko|SUP MID
Nidalee|Nidalee|JNG
Nilah|Nilah|BOT
Nocturne|Nocturne|JNG
Nunu|Nunu & Willump|JNG
Olaf|Olaf|TOP JNG
Orianna|Orianna|MID
Ornn|Ornn|TOP
Pantheon|Pantheon|JNG SUP TOP
Poppy|Poppy|SUP JNG TOP
Pyke|Pyke|SUP
Qiyana|Qiyana|JNG MID
Quinn|Quinn|TOP
Rakan|Rakan|SUP
Rammus|Rammus|JNG
RekSai|Rek'Sai|JNG TOP
Rell|Rell|SUP
Renata|Renata Glasc|SUP
Renekton|Renekton|TOP
Rengar|Rengar|JNG TOP
Riven|Riven|TOP
Rumble|Rumble|TOP MID
Ryze|Ryze|MID TOP
Samira|Samira|BOT
Sejuani|Sejuani|JNG TOP
Senna|Senna|SUP BOT
Seraphine|Seraphine|SUP BOT MID
Sett|Sett|TOP SUP
Shaco|Shaco|JNG SUP
Shen|Shen|TOP SUP
Shyvana|Shyvana|JNG
Singed|Singed|TOP
Sion|Sion|TOP MID
Sivir|Sivir|BOT
Skarner|Skarner|JNG TOP
Smolder|Smolder|BOT MID
Sona|Sona|SUP
Soraka|Soraka|SUP
Swain|Swain|SUP MID BOT
Sylas|Sylas|MID JNG
Syndra|Syndra|MID
TahmKench|Tahm Kench|TOP SUP
Taliyah|Taliyah|JNG MID
Talon|Talon|MID JNG
Taric|Taric|SUP
Teemo|Teemo|TOP
Thresh|Thresh|SUP
Tristana|Tristana|MID BOT
Trundle|Trundle|JNG TOP
Tryndamere|Tryndamere|TOP
TwistedFate|Twisted Fate|MID TOP BOT
Twitch|Twitch|BOT SUP
Udyr|Udyr|JNG TOP
Urgot|Urgot|TOP
Varus|Varus|BOT MID
Vayne|Vayne|BOT TOP
Veigar|Veigar|MID BOT
Velkoz|Vel'Koz|SUP MID
Vex|Vex|MID
Vi|Vi|JNG
Viego|Viego|JNG
Viktor|Viktor|MID TOP
Vladimir|Vladimir|MID TOP
Volibear|Volibear|TOP JNG
Warwick|Warwick|JNG TOP
MonkeyKing|Wukong|JNG TOP
Xayah|Xayah|BOT
Xerath|Xerath|SUP MID
XinZhao|Xin Zhao|JNG
Yasuo|Yasuo|MID TOP BOT
Yone|Yone|MID TOP
Yorick|Yorick|TOP
Yunara|Yunara|BOT
Yuumi|Yuumi|SUP
Zaahen|Zaahen|TOP JNG
Zac|Zac|JNG SUP TOP
Zed|Zed|MID JNG
Zeri|Zeri|BOT
Ziggs|Ziggs|BOT MID
Zilean|Zilean|SUP
Zoe|Zoe|MID
Zyra|Zyra|SUP JNG
`;

export const LEAGUE = catalog(TABLE.trim()
  .split("\n")
  .map((line) => {
    const [id, name, roles] = line.split("|");
    const [role, ...flex] = roles.split(" ") as Role[];
    return { id, name, role, flex };
  }));

export const portraitUrl = (id: string) => `https://ddragon.leagueoflegends.com/cdn/${DATA_DRAGON}/img/champion/${id}.png`;
