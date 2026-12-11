/**
 * 界面文案。
 *
 * 从 dsh-comfyui-album 继承（源码同源），键名保持不变，便于两边对照。
 * 新增文案必须同时补 zh 与 en —— 缺一个就会回退到 key 本身，界面上出现英文标识符。
 */
import { EN } from './i18n-en.js'
import { ZH } from './i18n-zh.js'

export const DICT = {
  zh: ZH,
  en: EN,
} as const

export type Dict = typeof DICT.zh
export type DictKey = keyof Dict
