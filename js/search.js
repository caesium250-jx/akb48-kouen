'use strict';

// 日文原名来自日程快照，读音和昵称参考 AKB48 官网成员资料及 48pedia。
// 中文、拼音和其他写法仅作搜索别名。与每日更新的 data.js 分开维护。
// 姓名、中文、拼音、罗马音、昵称、昵称罗马音、假名及其他别名
const memberAliases = [
  ["岩立沙穂", "岩立沙穗", "yan li sha sui", "iwatate saho", "さっほー", "sahho", "いわたてさほ sahhoo さほ"],
  ["福岡聖菜", "福冈圣菜", "fu gang sheng cai", "fukuoka seina", "せいちゃん", "seichan", "ふくおかせいな 圣菜 小圣菜"],
  ["髙橋彩音", "高桥彩音", "gao qiao cai yin", "takahashi ayane", "あやねちゃん", "ayanechan", "たかはしあやね 高橋彩音"],
  ["小栗有以", "小栗有以", "xiao li you yi", "oguri yui", "ゆいゆい", "yuiyui", "おぐりゆい 小栗子 栗子 有以有以 鱼鱼 鱼酱 yuyu"],
  ["橋本陽菜", "桥本阳菜", "qiao ben yang cai", "hashimoto haruna", "はるpyon", "harupyon", "はしもとはるな はるぴょん"],
  ["永野芹佳", "永野芹佳", "yong ye qin jia", "nagano serika", "せりちゃん", "serichan", "ながのせりか せりか"],
  ["下尾みう", "下尾美羽", "xia wei mei yu", "shitao miu", "みう", "miu", "したおみう 下尾美宇 下尾美优 下尾咪呜 下尾美優 xiaweimeiyou xiaweimiu miushitao"],
  ["行天優莉奈", "行天优莉奈", "xing tian you li nai", "gyoten yurina", "ゆりな", "yurina", "ぎょうてんゆりな gyoutenyurina gyouten 行天 hangtianyoulina"],
  ["倉野尾成美", "仓野尾成美", "cang ye wei cheng mei", "kuranoo narumi", "なる", "naru", "くらのおなるみ kuranonarumi 鸣 鸣酱 なるちゃん naruchan"],
  ["千葉恵里", "千叶惠里", "qian ye hui li", "chiba erii", "えりい", "erii", "ちばえりい 千叶惠理 千叶恵里 千葉惠里 erī"],
  ["黒須遥香", "黑须遥香", "hei xu yao xiang", "kurosu haruka", "はーちゃん", "haachan", "くろすはるか hachan 黑須遙香"],
  ["長友彩海", "长友彩海", "chang you cai hai", "nagatomo ayami", "あやみん", "ayamin", "ながともあやみ zhangyoucaihai"],
  ["武藤小麟", "武藤小麟", "wu teng xiao lin", "muto orin", "おりん", "orin", "むとうおりん mutouorin 小麒麟 麒麟"],
  ["山内瑞葵", "山内瑞葵", "shan nei rui kui", "yamauchi mizuki", "ずっきー", "zukki", "やまうちみずき zukkii zukky zuki 山內瑞葵 瑞葵 葵酱 小葵"],
  ["山根涼羽", "山根凉羽", "shan gen liang yu", "yamane suzuha", "ずんちゃん", "zunchan", "やまねすずは ずん"],
  ["徳永羚海", "德永羚海", "de yong ling hai", "tokunaga remi", "れみたん", "remitan", "とくながれみ れみ"],
  ["坂川陽香", "坂川阳香", "ban chuan yang xiang", "sakagawa hiyuka", "ひゆか", "hiyuka", "さかがわひゆか"],
  ["太田有紀", "太田有纪", "tai tian you ji", "ota yuki", "ゆきたん", "yukitan", "おおたゆき ootayuki ohtayuki ootayuuki"],
  ["佐藤綺星", "佐藤绮星", "zuo teng qi xing", "sato airi", "あいちゃん", "aichan", "さとうあいり satouairi satohairi 爱酱 あいり 星星 小星星"],
  ["橋本恵理子", "桥本惠理子", "qiao ben hui li zi", "hashimoto eriko", "えりちゃん", "erichan", "はしもとえりこ 橋本惠理子 桥本恵理子"],
  ["畠山希美", "畠山希美", "tian shan xi mei", "hatakeyama nozomi", "のんちゃん", "nonchan", "はたけやまのぞみ 畑山希美 baishanximei"],
  ["平田侑希", "平田侑希", "ping tian you xi", "hirata yuki", "ゆき", "yuki", "ひらたゆき hiratayuuki"],
  ["布袋百椛", "布袋百花", "bu dai bai hua", "hotei moka", "ほてちゃん", "hotechan", "ほていもか 布袋百桦 budaibaihua もか"],
  ["正鋳真優", "正铸真优", "zheng zhu zhen you", "masai mayuu", "まゆうちゃん", "mayuuchan", "まさいまゆう masaimayu mayuchan 正鑄真優 まゆう"],
  ["水島美結", "水岛美结", "shui dao mei jie", "mizushima miyuu", "みずみん", "mizumin", "みずしまみゆう mizushimamiyu"],
  ["山﨑空", "山崎空", "shan qi kong", "yamazaki sora", "そらら", "sorara", "やまざきそら yamasakisora そら"],
  ["秋山由奈", "秋山由奈", "qiu shan you nai", "akiyama yuna", "ゆなちゃん", "yunachan", "あきやまゆな ゆな"],
  ["新井彩永", "新井彩永", "xin jing cai yong", "arai sae", "さえちゃん", "saechan", "あらいさえ さえ"],
  ["工藤華純", "工藤华纯", "gong teng hua chun", "kudo kasumi", "かすみん", "kasumin", "くどうかすみ kudoukasumi kudohkasumi"],
  ["久保姫菜乃", "久保姬菜乃", "jiu bao ji cai nai", "kubo hinano", "ちゃんひな", "chanhina", "くぼひなの ひなの"],
  ["迫由芽実", "迫由芽实", "po you ya shi", "sako yumemi", "ゆめみん", "yumemin", "さこゆめみ 迫由芽實"],
  ["成田香姫奈", "成田香姬奈", "cheng tian xiang ji nai", "narita kohina", "こひ", "kohi", "なりたこひな こひな"],
  ["八木愛月", "八木爱月", "ba mu ai yue", "yagi azuki", "あづ", "azu", "やぎあづき adzu adu aduki adzuki あず あづき 月月 小月亮"],
  ["山口結愛", "山口结爱", "shan kou jie ai", "yamaguchi yui", "ゆいち", "yuichi", "やまぐちゆい ゆい"],
  ["伊藤百花", "伊藤百花", "yi teng bai hua", "ito momoka", "いともも", "itomomo", "いとうももか itoumomoka itohmomoka itoumomo 桃桃 百花花"],
  ["奥本カイリ", "奥本凯莉", "ao ben kai li", "okumoto kairi", "カイリ", "kairi", "おくもとかいり 奥本海莉 奥本凯里 奥本凯利 奧本凱莉 aobenhaili aobenkairi"],
  ["川村結衣", "川村结衣", "chuan cun jie yi", "kawamura yui", "かわゆい", "kawayui", "かわむらゆい ゆい"],
  ["大賀彩姫", "大贺彩姬", "da he cai ji", "oga saki", "さーちゃん", "saachan", "おおがさき sachan oogasaki ohgasaki"],
  ["近藤沙樹", "近藤沙树", "jin teng sha shu", "kondo saki", "こさき", "kosaki", "こんどうさき kondousaki kondohsaki"],
  ["丸山ひなた", "丸山日向", "wan shan ri xiang", "maruyama hinata", "まるちゃん", "maruchan", "まるやまひなた 丸山雏田 wanshanchutian wanshanhinata"],
  ["髙橋舞桜", "高桥舞樱", "gao qiao wu ying",﻿ "takahashi mao", "まーたん", "maatan", "たかはしまお matan 高橋舞櫻 高橋舞桜"],
  ["田中沙友利", "田中沙友利", "tian zhong sha you li", "tanaka sayuri", "さゆりん", "sayurin", "たなかさゆり"],
  ["牧戸愛茉", "牧户爱茉", "mu hu ai mo", "makito ema", "えまちゃん", "emachan", "まきとえま 牧戶愛茉"],
  ["森川優", "森川优", "sen chuan you", "morikawa yu", "ゆーゆ", "yuuyu", "もりかわゆう yuyu morikawayuu"],
  ["渡邉葵心", "渡边葵心", "du bian kui xin", "watanabe kiko", "きこちゃん", "kikochan", "わたなべきこ 渡辺葵心 渡邊葵心"],
  ["大西ゆな", "大西优奈", "da xi you nai", "oonishi yuna", "ゆーちゃん", "yuuchan", "おおにしゆな yuchan onishiyuna ohnishiyuna 大西由奈 大西優奈 daxiyuna"],
  ["長谷川百々花", "长谷川百百花", "chang gu chuan bai bai hua", "hasegawa momoka", "はせもも", "hasemomo", "はせがわももか 长谷川百々花 长谷川百花 changguchuanbaihua zhangguchuanbaibaihua"],
  ["前田衣澄", "前田衣澄", "qian tian yi cheng", "maeda izumi", "いず", "izu", "まえだいずみ"],
  ["山内利乃明", "山内利乃明", "shan nei li nai ming", "yamauchi rinoa", "りのあ", "rinoa", "やまうちりのあ 山內利乃明"],
  ["向井地美音", "向井地美音", "xiang jing di mei yin", "mukaichi mion", "みーおん", "miion", "むかいちみおん mion 美音酱 咪音"],
  ["鈴木くるみ", "铃木胡桃", "ling mu hu tao", "suzuki kurumi", "くるるん", "kururun", "すずきくるみ 鈴木胡桃 铃木久留美 lingmujiuliumei lingmukurumi"],
  ["田口愛佳", "田口爱佳", "tian kou ai jia", "taguchi manaka", "まなか", "manaka", "たぐちまなか"],
  ["大盛真歩", "大盛真步", "da sheng zhen bu", "omori maho", "まほぴょん", "mahopyon", "おおもりまほ oomorimaho ohmorimaho"],
  ["白鳥沙怜", "白鸟沙怜", "bai niao sha lian", "shiratori sari", "さりい", "sarii", "しらとりさり sari"],
  ["花田藍衣", "花田蓝衣", "hua tian lan yi", "hanada mei", "めいめい", "meimei", "はなだめい めい"],
  ["相笠萌", "相笠萌", "xiang li meng", "aigasa moe", "もえちゃん", "moechan", "あいがさもえ"],
  ["梅田綾乃", "梅田绫乃", "mei tian ling nai", "umeta ayano", "うめたん", "umetan", "うめたあやの umedaayano"],
  ["大島涼花", "大岛凉花", "da dao liang hua", "oshima ryoka", "りょーちゃん", "ryochan", "おおしまりょうか ooshimaryouka ohshimaryoka ooshimaryoka oshimaryouka ryouchan"],
  ["岡田彩花", "冈田彩花", "gang tian cai hua", "okada ayaka", "あやか", "ayaka", "おかだあやか"],
  ["北澤早紀", "北泽早纪", "bei ze zao ji", "kitazawa saki", "さっきー", "sakki", "きたざわさき sakkii"],
  ["篠崎彩奈", "筱崎彩奈", "xiao qi cai nai", "shinozaki ayana", "あやなん", "ayanan", "しのざきあやな 篠崎彩奈"],
  ["髙島祐利奈", "高岛佑利奈", "gao dao you li nai", "takashima yurina", "ゆーりん", "yuurin", "たかしまゆりな 高島祐利奈 高岛祐利奈 yurin"],
  ["村山彩希", "村山彩希", "cun shan cai xi", "murayama yuiri", "ゆいりー", "yuirii", "むらやまゆいり yuiri 苹果 苹果酱 小苹果 りんご ringo pingguo"],
  ["茂木忍", "茂木忍", "mao mu ren", "mogi shinobu", "もぎちゃん", "mogichan", "もぎしのぶ もぎ"],
];

const characterVariants = {
  髙:'高', 﨑:'崎', 邊:'边', 邉:'边', 辺:'边', 內:'内', 德:'徳', 櫻:'樱', 桜:'樱',
  惠:'恵', 祐:'佑', 穂:'穗', 歩:'步', 鑄:'铸', 鋳:'铸', 黑:'黒', 戶:'户', 戸:'户',
  體:'体', 劇:'剧', 場:'场', 誕:'诞', 夢:'梦', 愛:'爱', 別:'别', 紀:'纪', 記:'记',
  戀:'恋', 畢:'毕', 業:'业', 牽:'牵', 從:'从', 這:'这', 裡:'里', 開:'开', 獻:'献', 給:'给'
};

function searchKey(value) {
  return value.normalize('NFKC').toLowerCase()
    .replace(/[ぁ-んァ-ヶ一-龥﨑髙]/gu, c => characterVariants[c] || (c >= 'ァ' && c <= 'ヶ'
      ? String.fromCharCode(c.charCodeAt(0) - 0x60) : c))
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC')
    .replace(/[\s·・.'’_「」“”\-]/g, '');
}

const memberIndex = new Map(memberAliases.map(([name, zh, pinyin, romaji, nick, nickLatin, extra]) => {
  const [family, given] = romaji.split(' ');
  const initials = pinyin.split(' ').map(part => part[0]).join('');
  const keys = new Set([name, zh, pinyin, romaji, family, given, given + family, nick, nickLatin,
    ...extra.split(' ')].map(searchKey));
  return [name, { keys, initials, zh, romaji, nick, nickLatin }];
}));

// 完整读音优先，﻿避免搜索 Airi 时同时选中 Kairi。名单外的新成员仍可搜官网原名。
function searchMembers(names, query) {
  const term = searchKey(query);
  if (!term) return new Set(names);
  const exact = new Set(), partial = new Set();
  for (const name of names) {
    const profile = memberIndex.get(name);
    const keys = profile?.keys || new Set([searchKey(name)]);
    if (keys.has(term) || profile?.initials === term) exact.add(name);
    else if ([...keys].some(key => key.includes(term))) partial.add(name);
  }
  return exact.size ? exact : partial;
}
