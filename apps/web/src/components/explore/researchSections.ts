import type {ExplorePanelId} from '../../../../../packages/contracts/src/explore'
type Section={label:string,question:string,panels:ExplorePanelId[],operators:string[]}
export const sections:Section[]=[
 {label:'研究总览',question:'这份研究覆盖了多少讨论？',panels:['P01','P02'],operators:['audit']},
 {label:'市场与趋势',question:'讨论集中在哪些社区和时段？',panels:['P03','P06','P07','P08'],operators:['timeline','segments']},
 {label:'用户与需求',question:'用户在什么情境中提出需求？',panels:['P10','P04','P05'],operators:['needs','segments']},
 {label:'品牌与竞品',question:'哪些产品在同一场景下被比较？',panels:['P13','P14'],operators:['compare','network']},
 {label:'行为与决策',question:'从考虑到实际行动，用户经历了什么？',panels:['P12','P11'],operators:['paths','network']},
 {label:'机会与风险',question:'哪些线索值得验证，哪些存在分歧？',panels:['P09','P11'],operators:['opportunities','signals','stances']},
 {label:'证据中心',question:'判断来自哪些原话，有没有反例？',panels:['P02'],operators:['audit','stances']}
]
