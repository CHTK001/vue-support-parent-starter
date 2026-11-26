/**
 * 参考用户提供的棕松鼠侧身图重绘的矢量源稿。
 * 所有轮廓均为可编辑路径；不嵌入位图。动作帧共用身体分件，各自有独立关节轮廓。
 * 导出：node packages/ui/src/components/ReChart/topology/squirrel/export.mjs
 */
export interface Mark { tag: 'path' | 'ellipse' | 'circle'; attrs: Record<string, string | number> }
export interface Pose {
  name: string; label: string; lift: number; tilt: number; tail: number; head: number
  legs: Mark[][]; mouth: 'closed' | 'pick' | 'spit'; blink?: boolean
}
const color = (role: string) => `var(--critter-squirrel-${role})`
const ink = color('outline')
function path(d: string, fill = color('fur'), stroke: string = ink, width = 1.8): Mark {
  return { tag: 'path', attrs: { d, fill, stroke, 'stroke-width': width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } }
}
const line = (d: string, role = 'shadow', width = .8) => path(d, 'none', color(role), width)

export const tail: Mark[] = [
  path('M96 145C74 149 54 137 48 122L55 126 44 113 51 116 41 101 49 106 41 88 49 96 46 76 53 85 52 66 60 77C63 64 55 50 45 49C29 47 20 62 15 71L17 57 9 67 13 51 5 58C9 42 17 32 30 26L13 29 28 19 18 20 39 13 28 11C44 4 62 9 72 17L64 5C80 10 90 21 94 35L94 20C108 35 110 48 110 62L116 43C126 70 113 86 104 104L115 94C112 112 92 126 96 145Z'),
  path('M88 136C68 130 62 115 62 98C62 75 81 66 78 48C76 32 60 20 40 20C59 14 80 26 88 42C103 72 80 85 80 107C80 119 84 127 88 136Z', color('light'), 'none'),
  path('M94 136C84 113 95 99 103 82C108 72 110 61 107 50C109 75 95 80 94 94L98 88C91 107 87 120 94 136Z', color('shadow'), 'none'),
  ...[
    'M29 28q15-5 30 4', 'M21 38q20-11 40-1', 'M19 47q19-13 31-6',
    'M42 18q17 0 27 10', 'M64 27q13 11 16 24', 'M69 38q9 11 9 21',
    'M57 20q12 4 18 13', 'M83 37q11 19 8 29', 'M87 54q6 15-1 28',
    'M72 64q-7 13-6 22', 'M76 78q-8 18-6 27', 'M79 100q-1 13 5 25',
    'M57 100q-1 14 7 24', 'M52 93l6 10', 'M60 121l13 13', 'M83 17q10 11 14 24',
    'M103 63q-3 15-10 23', 'M102 104l-7 12', 'M68 111l6 14',
  ].map(d => line(d, 'fur', 1.25)),
  line('M53 32q11 2 17 9M58 49q7 5 6 12M71 91q-2 11 0 17M78 117l5 10', 'cream', .65),
]
export const body: Mark[] = [
  path('M78 136C87 116 107 106 127 111C143 114 155 119 171 110L186 101 194 127C185 145 166 153 149 157C132 166 119 175 98 169C80 166 71 153 78 136Z'),
  path('M104 159C123 154 137 150 152 145C166 139 176 129 180 119L188 128C175 148 159 153 145 157C128 166 115 169 104 163Z', color('cream'), 'none'),
  path('M85 136C98 116 114 116 129 120C143 124 150 127 164 122C145 135 129 128 111 132C99 136 96 146 93 151Z', color('light'), 'none'),
  path('M105 162C123 160 136 151 145 147C154 144 168 139 177 132C164 151 149 151 137 158C121 167 113 169 105 162Z', color('shadow'), 'none'),
  ...['M103 120l7 2m2-4 7 2m5 2 7 2m-30 5 6 1m6-3 6 2m6 1 5 1m-20 5 7 1m6-1 5 1m-26 5 7 1m9 0 5 1m6-9 6 1m5-6 6 1m4 4 5-1m-1 7 5-1m-14 4 5-1m-14 7 5-1m-31-7 4 1', 'M159 121l4 3m2-6 5 1m-6 9 4-1m-9 8 5-1'].map(d => line(d, 'shadow', .7)),
]
export const head: Mark[] = [
  path('M199 91C202 81 202 70 208 66C216 66 220 78 220 92Z', color('shadow')),
  path('M178 118C169 114 169 102 177 93C174 84 172 72 177 65C186 57 198 73 200 85C215 82 232 90 236 103L245 112C251 119 243 129 233 131L223 139 204 139C200 143 198 150 193 154L192 146 187 153 188 144 183 148 185 138C174 135 171 128 178 118Z'),
  path('M179 91C175 79 176 68 181 67C187 66 195 79 196 91L189 100 186 98Z', color('shadow'), 'none'),
  path('M180 75C181 72 184 73 187 77L193 91 187 96C184 90 180 84 180 75Z', color('light'), 'none'),
  path('M179 106C186 97 192 91 201 89C214 86 230 93 233 103C220 94 210 94 201 100C194 105 190 115 181 118Z', color('light'), 'none'),
  path('M200 120C207 115 214 116 220 119L235 121C239 124 236 130 232 132C224 131 219 134 215 136L204 136 198 143 198 137 194 141 195 134C190 129 193 123 200 120Z', color('cream'), 'none'),
  path('M206 102C209 95 218 95 224 100C229 105 229 112 226 116C221 114 217 118 210 116C205 114 204 108 206 102Z', color('cream'), 'none'),
  { tag: 'ellipse', attrs: { cx: 218, cy: 107, rx: 6.3, ry: 7.4, fill: ink } },
  { tag: 'circle', attrs: { cx: 220, cy: 103.7, r: 2.1, fill: 'var(--critter-paper)' } },
  { tag: 'circle', attrs: { cx: 214.8, cy: 110.4, r: .8, fill: color('light') } },
  path('M240 113Q246 109 248 115Q247 121 242 120Q239 118 240 113Z', color('shadow')),
  line('M241 121q-1 8-8 10m-9-2q6 3 11-1', 'outline', 1.25),
  line('M230 120q-10-1-20 2m20 1q-12 2-21 8m21-4-15 10m32-17 8-4m-8 8 8 1m-10 1 8 5', 'outline', .65),
  line('M185 99l-1-6m4 9 1-6m-8 14 3-3m9 5 3-3m2-16 4 1m3-4 4 1m6 1 4 2m-20 37-1 5', 'shadow', .65),
]

type Point = [number, number]
/** 沿髋/肩—膝/肘—腕/踝画弯曲肢体，每帧都生成不同的路径轮廓。 */
function leg(hip: Point, knee: Point, ankle: Point, front: boolean, far: boolean): Mark[] {
  const [hx, hy] = hip, [kx, ky] = knee, [ax, ay] = ankle
  const thick = front ? 11 : 14, shade = color(far ? 'shadow' : 'fur')
  const limb = `M${hx} ${hy}Q${hx + (front ? -6 : 6)} ${ky - 3} ${kx} ${ky}Q${kx - 2} ${(ky + ay) / 2} ${ax} ${ay}`
  return [
    path(limb, 'none', ink, thick + 3),
    path(limb, 'none', shade, thick),
    ...(!front && !far ? [
      path(`M${hx - 12} ${hy - 17}C${hx + 6} ${hy - 20} ${hx + 21} ${hy - 6} ${hx + 14} ${hy + 9}C${hx + 8} ${hy + 24} ${hx - 10} ${hy + 24} ${hx - 20} ${hy + 12}Z`, shade, 'none'),
      line(`M${hx + 10} ${hy - 9}C${hx + 21} ${hy + 4} ${hx + 7} ${hy + 22} ${hx - 6} ${hy + 21}`, 'outline', 1.6),
      line(`M${hx - 11} ${hy - 9}q12-6 19 4m-23 3 5-1m-3 5 5-1`, 'light', .8),
    ] : []),
    path(`M${ax - 4} ${ay - 3}C${ax + 1} ${ay - 5} ${ax + 10} ${ay - 1} ${ax + 12} ${ay + 4}L${ax + 12} ${ay + 6}Q${ax + 7} ${ay + 7} ${ax + 3} ${ay + 5}L${ax - 7} ${ay + 5}Q${ax - 10} ${ay + 2} ${ax - 4} ${ay - 3}Z`, shade),
    line(`M${ax + 7} ${ay}q4 1 4 5m-9-6q4 1 5 6m-10-5q3 1 4 5`, 'outline', 1),
    ...(!far ? [line(`M${hx - 2} ${hy + 5}Q${kx - 2} ${ky - 2} ${kx + 1} ${ky + 1}`, 'light', 1)] : []),
  ]
}
// 后远、前远、后近、前近；落地、蹬伸、腾空、收腿均有独立轮廓。
const joints: [Point, Point, Point, Point, Point, Point, Point, Point][] = [
  [[114,155],[136,174],[188,144],[215,151],[89,157],[72,176],[179,149],[191,170]],
  [[111,151],[127,169],[192,141],[223,146],[92,156],[76,173],[179,148],[182,169]],
  [[104,149],[116,158],[193,143],[224,156],[99,152],[90,167],[176,145],[171,162]],
  [[98,150],[91,163],[191,150],[207,171],[107,151],[111,162],[175,143],[176,153]],
  [[94,155],[75,176],[182,152],[191,173],[112,153],[132,170],[181,144],[205,151]],
  [[95,155],[78,171],[177,150],[181,170],[111,155],[134,176],[188,141],[218,146]],
  [[101,151],[93,164],[175,145],[174,160],[108,154],[122,174],[192,142],[223,152]],
  [[109,151],[119,164],[179,144],[185,153],[98,155],[91,175],[192,148],[212,168]],
]
function legs(j: typeof joints[number]) {
  return [leg([105,144], j[0], j[1], false, true), leg([182,126], j[2], j[3], true, true), leg([101,143], j[4], j[5], false, false), leg([180,125], j[6], j[7], true, false)]
}
export const poses: Pose[] = joints.map((joint, i) => ({
  name: `run-${String(i + 1).padStart(2, '0')}`, label: ['落地', '承重', '蹬伸', '腾空', '前伸', '落爪', '收腿', '回摆'][i],
  lift: [0, -1, -3, -5, -4, -2, 0, -1][i], tilt: [0, -1, -2, -1, 0, 1, 1, 0][i], tail: [-4, -2, 2, 5, 6, 3, 0, -3][i], head: [0, 0, 1, 2, 1, 0, -1, 0][i], legs: legs(joint), mouth: 'closed',
}))
const standing = legs([[110,156],[130,174],[187,146],[207,164],[96,157],[89,175],[181,150],[194,173]])
poses.push(
  { name: 'idle', label: '停靠等待', lift: 0, tilt: 0, tail: -2, head: 0, legs: standing, mouth: 'closed' },
  { name: 'pickup', label: '低头叼取', lift: 1, tilt: 1, tail: -5, head: 7, legs: standing, mouth: 'pick' },
  { name: 'spit', label: '抬头吐出', lift: -1, tilt: -1, tail: 4, head: -6, legs: standing, mouth: 'spit' },
  { name: 'blink', label: '停靠眨眼', lift: 0, tilt: 0, tail: 1, head: 0, legs: standing, mouth: 'closed', blink: true },
)
export const openMouth: Mark[] = [path('M232 129q7 1 11-7q4 7-3 11q-5 2-8-4Z', ink), path('M237 132q3-3 5-1l-2 2Z', 'var(--critter-cheek)', 'none')]
export const closedEye: Mark[] = [path('M211 107q7 5 14-1', 'none', ink, 1.8)]
export const viewBox = '-14 -8 284 208'
export const runFrameSeconds = .075
