import {
  body,
  closedEye,
  head,
  openMouth,
  poses,
  tail,
  type Mark,
  type Pose,
} from "../../ReChart/topology/squirrel/artwork";

const SVG_NS = "http://www.w3.org/2000/svg";

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  Object.entries(attrs).forEach(([name, value]) => node.setAttribute(name, String(value)));
  return node;
}

function appendMarks(parent: SVGElement, marks: Mark[]): void {
  marks.forEach(({ tag, attrs }) => parent.appendChild(el(tag, attrs)));
}

function definePart(defs: SVGDefsElement, id: string, marks: Mark[]): void {
  const part = el("g", { id });
  appendMarks(part, marks);
  defs.appendChild(part);
}

function definePose(defs: SVGDefsElement, id: string, pose: Pose): void {
  const poseGroup = el("g", { id: `${id}-${pose.name}` });
  const bodyGroup = el("g", { transform: `translate(0 ${pose.lift}) rotate(${pose.tilt} 140 135)` });
  bodyGroup.appendChild(el("use", { href: `#${id}-tail`, transform: `rotate(${pose.tail} 91 139)` }));
  pose.legs.slice(0, 2).forEach((leg, index) => {
    const group = el("g", { class: "flow-squirrel-leg", "data-limb": index === 0 ? "rear-far" : "front-far" });
    appendMarks(group, leg);
    bodyGroup.appendChild(group);
  });
  bodyGroup.appendChild(el("use", { href: `#${id}-body` }));
  const headGroup = el("g", { transform: `rotate(${pose.head} 185 126)` });
  headGroup.appendChild(el("use", { href: `#${id}-head` }));
  if (pose.mouth !== "closed") headGroup.appendChild(el("use", { href: `#${id}-open-mouth` }));
  if (pose.blink) {
    headGroup.appendChild(el("ellipse", { cx: 218, cy: 107, rx: 7, ry: 9, fill: "var(--critter-squirrel-light)" }));
    headGroup.appendChild(el("use", { href: `#${id}-closed-eye` }));
  }
  bodyGroup.appendChild(headGroup);
  pose.legs.slice(2).forEach((leg, index) => {
    const group = el("g", { class: "flow-squirrel-leg", "data-limb": index === 0 ? "rear-near" : "front-near" });
    appendMarks(group, leg);
    bodyGroup.appendChild(group);
  });
  poseGroup.appendChild(bodyGroup);
  defs.appendChild(poseGroup);
}

/** Reuses ReChart's vector artwork to create an animated SVG courier following a path id. */
export function createSquirrelCourier(trackId: string, seed: string): SVGGElement {
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) hash = (hash * 31 + seed.charCodeAt(index)) % 1000;
  const begin = `-${((hash % 360) / 100).toFixed(2)}s`;
  const id = `flow-squirrel-${trackId.replace(/[^A-Za-z0-9_-]/g, "_")}`;
  const root = el("g", { class: "flow-edge-squirrel", "aria-hidden": "true", transform: "translate(-20 -14) scale(.15)" });
  const defs = el("defs");
  definePart(defs, `${id}-body`, body);
  definePart(defs, `${id}-tail`, tail);
  definePart(defs, `${id}-head`, head);
  definePart(defs, `${id}-open-mouth`, openMouth);
  definePart(defs, `${id}-closed-eye`, closedEye);
  poses.forEach((pose) => definePose(defs, id, pose));
  root.appendChild(defs);

  const motion = el("animateMotion", { dur: "3.2s", begin, rotate: "auto", repeatCount: "indefinite" });
  motion.appendChild(el("mpath", { href: `#${trackId}` }));
  root.appendChild(motion);
  poses.slice(0, 8).forEach((pose, index) => {
    const frame = el("use", { href: `#${id}-${pose.name}`, opacity: index === 0 ? 1 : 0, "data-frame": pose.name });
    const start = index / 8;
    const end = (index + 1) / 8;
    const times = [...new Set([0, start, end, 1])].sort((a, b) => a - b);
    frame.appendChild(el("animate", {
      attributeName: "opacity",
      values: times.map((time) => (time >= start && time < end ? 1 : 0)).join(";"),
      keyTimes: times.join(";"),
      calcMode: "discrete",
      dur: "0.6s",
      begin,
      repeatCount: "indefinite",
    }));
    root.appendChild(frame);
  });
  return root;
}
