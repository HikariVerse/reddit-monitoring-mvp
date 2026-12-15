export interface MeaningContext {
  id: string;
  label: string;
  match: RegExp;
  includeTerms: string[];
  excludeTerms: string[];
}

export type QueryMeanings = {
  names: string[];
  variants: string[];
  meanings: MeaningContext[];
};

// Curated bilingual polysemy registry for high-frequency cross-border e-commerce & tech headwords.
// Context tests disambiguate text that already belongs to the authorized result,
// and includeTerms/excludeTerms push the user's chosen sense down into retrieval & analysis.
export const appleMeanings: QueryMeanings = {
  names: ["Apple", "苹果"],
  variants: ["apples"],
  meanings: [
    {
      id: "company",
      label: "苹果公司 / 数码产品",
      match: /\b(?:iphone\d*|ipad|imac|m[1-9] mac|macbook|macos|ios\d*|watchos|airpods|icloud|apple (?:watch|inc|store|pay|music|tv|silicon|intelligence|id)|app store|tim cook|cupertino)\b|苹果(?:公司|手机|手表|电脑|商店|系统|股价|新品|发布会|笔记本)|库克|果粉/iu,
      includeTerms: ["iPhone", "MacBook", "iPad", "AirPods", "iOS", "macOS", "Apple Watch", "苹果手机", "苹果公司"],
      excludeTerms: ["水果", "果园", "红富士", "果汁", "苹果派", "orchard", "cider", "honeycrisp", "apple pie"],
    },
    {
      id: "fruit",
      label: "苹果水果 / 食品",
      match: /\b(?:orchards?|fruits?|cider|apple (?:juice|pie|trees?|sauce|picking)|granny smith|honeycrisp|applesauce)\b|水果|果园|果肉|果树|果汁|果农|红富士|苹果(?:派|醋|酱|干|味|采摘|保鲜|产地|脆片|冷藏)/iu,
      includeTerms: ["水果", "红富士", "果汁", "果园", "apple juice", "apple pie", "cider", "orchard", "honeycrisp"],
      excludeTerms: ["iPhone", "MacBook", "iPad", "AirPods", "iOS", "macOS", "Tim Cook", "苹果手机", "苹果公司"],
    },
  ],
};

export const POLYSEMY_REGISTRY: QueryMeanings[] = [
  appleMeanings,
  {
    names: ["Amazon", "亚马逊"],
    variants: ["amazons"],
    meanings: [
      {
        id: "ecommerce",
        label: "亚马逊电商 / AWS",
        match: /\b(?:aws|prime|fba|seller|kindle|alexa|echo|jeff bezos|andy jassy|prime day|marketplace|fulfillment)\b|亚马逊(?:电商|卖家|跨境|店铺|会员|云|仓库|物流)|跨境卖家/iu,
        includeTerms: ["Amazon FBA", "AWS", "Prime", "Kindle", "亚马逊卖家", "亚马逊电商"],
        excludeTerms: ["雨林", "河流域", "热带雨林", "rainforest", "amazon river", "deforestation"],
      },
      {
        id: "rainforest",
        label: "亚马逊雨林 / 地理生态",
        match: /\b(?:rainforest|amazon river|brazil|deforestation|jungle|biodiversity|basin|ecosystem)\b|雨林|热带雨林|巴西|流域|生态|砍伐/iu,
        includeTerms: ["rainforest", "Amazon river", "雨林", "热带雨林"],
        excludeTerms: ["AWS", "FBA", "Prime Day", "Kindle", "卖家", "电商"],
      },
    ],
  },
  {
    names: ["Switch"],
    variants: ["switches"],
    meanings: [
      {
        id: "nintendo",
        label: "任天堂 Switch 游戏机",
        match: /\b(?:nintendo|joy-?con|oled|switch 2|mario|zelda|eshop|handheld|dock)\b|任天堂|掌机|卡带|游戏机|塞尔达|马里奥/iu,
        includeTerms: ["Nintendo Switch", "Switch 2", "Joy-Con", "任天堂", "掌机"],
        excludeTerms: ["轴体", "机械轴", "交换机", "ethernet", "keycap", "cherry mx"],
      },
      {
        id: "keyboard_switch",
        label: "机械键盘轴体",
        match: /\b(?:mechanical keyboard|cherry mx|tactile|linear|clicky|hot-?swap|keycap|gateron|kailh|lubed)\b|轴体|青轴|红轴|茶轴|机械键盘|热插拔|键帽/iu,
        includeTerms: ["mechanical switch", "linear switch", "tactile", "轴体", "机械键盘"],
        excludeTerms: ["Nintendo", "任天堂", "Joy-Con", "Zelda", "交换机"],
      },
      {
        id: "network_switch",
        label: "网络交换机",
        match: /\b(?:ethernet|poe|vlan|gigabit|10gbe|cisco|ubiquiti|unifi|managed switch|sfp\+?)\b|交换机|千兆|网口|路由器|局域网/iu,
        includeTerms: ["PoE switch", "Ethernet switch", "UniFi", "交换机"],
        excludeTerms: ["Nintendo", "任天堂", "keycap", "键帽"],
      },
    ],
  },
  {
    names: ["Ring"],
    variants: ["rings"],
    meanings: [
      {
        id: "smart_doorbell",
        label: "Ring 智能门铃 / 安防摄像头",
        match: /\b(?:doorbell|camera|chime|security|motion|subscription|amazon ring|floodlight|protect plan)\b|门铃|摄像头|监控|安防/iu,
        includeTerms: ["Ring doorbell", "Ring camera", "智能门铃", "安防摄像头"],
        excludeTerms: ["Oura", "戒指", "钻戒", "wedding ring", "diamond", "jewelry"],
      },
      {
        id: "smart_ring",
        label: "智能戒指 / 穿戴设备",
        match: /\b(?:oura|galaxy ring|ultrahuman|sleep tracking|hrv|wearable|smart ring|titanium)\b|智能戒指|睡眠监测|穿戴|心率/iu,
        includeTerms: ["smart ring", "Oura Ring", "Galaxy Ring", "智能戒指"],
        excludeTerms: ["doorbell", "门铃", "钻戒", "wedding"],
      },
      {
        id: "jewelry",
        label: "首饰 / 戒指",
        match: /\b(?:diamond|engagement|wedding|gold|silver|carat|jeweler|jewelry|band)\b|钻戒|婚戒|首饰|黄金|银饰|珠宝/iu,
        includeTerms: ["engagement ring", "diamond ring", "钻戒", "婚戒"],
        excludeTerms: ["doorbell", "camera", "Oura", "门铃"],
      },
    ],
  },
  {
    names: ["Steam"],
    variants: [],
    meanings: [
      {
        id: "gaming",
        label: "Steam 游戏平台 / Steam Deck",
        match: /\b(?:valve|steam deck|pc gaming|sale|wishlist|proton|steamos|library|game)\b|游戏平台|掌机|夏促|冬促|喜加一|联机/iu,
        includeTerms: ["Steam Deck", "Valve", "SteamOS", "PC game", "游戏"],
        excludeTerms: ["蒸汽挂烫机", "拖把", "steamer", "steam mop", "iron"],
      },
      {
        id: "appliance",
        label: "蒸汽家电 / 挂烫与清洁",
        match: /\b(?:steamer|steam mop|steam iron|garment|cleaner|boiler|espresso|steam wand)\b|挂烫机|蒸汽拖把|熨斗|蒸汽清洁|奶泡/iu,
        includeTerms: ["garment steamer", "steam mop", "蒸汽拖把", "挂烫机"],
        excludeTerms: ["Valve", "Steam Deck", "SteamOS", "游戏"],
      },
    ],
  },
  {
    names: ["Meta"],
    variants: [],
    meanings: [
      {
        id: "company",
        label: "Meta 公司 / Quest / Llama AI",
        match: /\b(?:zuckerberg|facebook|instagram|whatsapp|quest|llama|ray-?ban|threads|reality labs|vr)\b|扎克伯格|元宇宙|大模型|头显|眼镜/iu,
        includeTerms: ["Meta Quest", "Llama", "Meta Ray-Ban", "Facebook", "扎克伯格"],
        excludeTerms: ["gaming meta", "tier list", "nerf", "buff", "版本答案"],
      },
      {
        id: "gaming_meta",
        label: "游戏版本环境 (Meta)",
        match: /\b(?:tier list|nerf|buff|patch|loadout|build|ranked|esports|op)\b|版本答案|强势阵容|削弱|加强|排位/iu,
        includeTerms: ["tier list", "patch meta", "loadout", "版本答案"],
        excludeTerms: ["Zuckerberg", "Facebook", "Quest", "Llama"],
      },
    ],
  },
  {
    names: ["Tesla", "特斯拉"],
    variants: [],
    meanings: [
      {
        id: "ev_company",
        label: "特斯拉汽车 / 能源与股价",
        match: /\b(?:model [3ysx]|cybertruck|fsd|autopilot|supercharger|elon musk|tsla|powerwall|megapack|ev)\b|电动车|新能源|超充|智驾|马斯克|股价|交付/iu,
        includeTerms: ["Model Y", "Model 3", "Cybertruck", "FSD", "特斯拉汽车", "马斯克"],
        excludeTerms: ["Nikola Tesla", "尼古拉", "交流电", "tesla coil"],
      },
      {
        id: "inventor",
        label: "尼古拉·特斯拉 / 电磁物理",
        match: /\b(?:nikola tesla|tesla coil|alternating current|edison|inventor|wardenclyffe)\b|尼古拉|特斯拉线圈|交流电|爱迪生|发明家/iu,
        includeTerms: ["Nikola Tesla", "Tesla coil", "尼古拉·特斯拉", "特斯拉线圈"],
        excludeTerms: ["Model Y", "Cybertruck", "TSLA", "FSD", "Elon Musk"],
      },
    ],
  },
];

// Generic domain-sense buckets used as a data-driven fallback for ANY polysemous keyword not in the static registry.
export const GENERIC_DOMAIN_SENSES: MeaningContext[] = [
  {
    id: "domain_tech",
    label: "科技 / 数码与软件",
    match: /\b(?:app|software|hardware|ai|model|gpu|cpu|battery|bluetooth|wifi|usb|firmware|update|device|laptop|phone|cloud|api|code|release)\b|软件|硬件|数码|芯片|蓝牙|续航|固件|模型|科技|应用/iu,
    includeTerms: ["software", "hardware", "device", "app", "AI", "科技", "数码", "软件"],
    excludeTerms: [],
  },
  {
    id: "domain_consumer",
    label: "消费 / 选购与使用体验",
    match: /\b(?:buy|price|worth|review|quality|return|refund|shipping|warranty|discount|deal|recommend|alternative|comfort|durable|size|fit)\b|购买|价格|评测|推荐|退货|质量|性价比|好用|体验|尺寸|发货/iu,
    includeTerms: ["review", "price", "buy", "recommend", "质量", "价格", "评测", "体验"],
    excludeTerms: [],
  },
  {
    id: "domain_business",
    label: "商业 / 资本与行业动态",
    match: /\b(?:stock|earnings|revenue|market share|ceo|ipo|funding|valuation|acquisition|tariff|policy|quarter|investor|layoff|supply chain)\b|股价|财报|营收|融资|估值|收购|关税|政策|供应链|行业/iu,
    includeTerms: ["earnings", "revenue", "market", "funding", "财报", "股价", "行业"],
    excludeTerms: [],
  },
  {
    id: "domain_lifestyle",
    label: "生活 / 饮食与娱乐",
    match: /\b(?:recipe|taste|cook|food|fruit|travel|hotel|movie|music|game|fitness|outdoor|camp|hiking|pet|coffee|diet)\b|美食|口感|水果|旅行|电影|音乐|游戏|户外|露营|健身|生活/iu,
    includeTerms: ["food", "travel", "movie", "music", "lifestyle", "生活", "美食", "户外"],
    excludeTerms: [],
  },
];

export function queryMeanings(query: string): QueryMeanings | undefined {
  const normalized = query.normalize("NFKC").toLowerCase().trim();
  return POLYSEMY_REGISTRY.find((entry) =>
    entry.names.some((name) => name.toLowerCase() === normalized) ||
    entry.variants.some((v) => v.toLowerCase() === normalized),
  );
}

export function hasMeanings(query: string): boolean {
  return (queryMeanings(query)?.meanings.length ?? 0) > 1;
}
