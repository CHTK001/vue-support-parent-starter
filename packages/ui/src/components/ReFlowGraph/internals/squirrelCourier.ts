import {
  body,
  head,
  poses,
  runFrameSeconds,
  tail,
  type Mark,
  type Pose,
} from "../../ReChart/topology/squirrel/artwork";

const SVG_NS = "http://www.w3.org/2000/svg";
let nextTrackId = 0;

/** Unique across graph instances, including edges with the same business id. */
export function createCourierTrackId(): string {
  return `flow-courier-track-${++nextTrackId}`;
}

export function observeCourierVisibility(host: Element, getSvg: () => SVGSVGElement | null) {
  let visible = true;
  const apply = () => {
    const svg = getSvg();
    if (!svg) return;
    if (visible) svg.unpauseAnimations();
    else svg.pauseAnimations();
  };
  const observer = typeof IntersectionObserver === "undefined"
    ? null
    : new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        apply();
      });
  observer?.observe(host);
  return { apply, disconnect: () => observer?.disconnect() };
}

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
  const root = el("g", { class: "flow-edge-squirrel", "aria-hidden": "true", "pointer-events": "none" });
  const defs = el("defs");
  definePart(defs, `${id}-body`, body);
  definePart(defs, `${id}-tail`, tail);
  definePart(defs, `${id}-head`, head);
  const runPoses = poses.filter((pose) => pose.name.startsWith("run-"));
  runPoses.forEach((pose) => definePose(defs, id, pose));
  root.appendChild(defs);

  const motion = el("animateMotion", { dur: "3.2s", begin, rotate: "auto", repeatCount: "indefinite" });
  motion.appendChild(el("mpath", { href: `#${trackId}` }));
  root.appendChild(motion);
  // Keep artwork scaling inside the motion carrier so travel uses graph coordinates.
  const visual = el("g", { transform: "scale(.15) translate(-128 -100)" });
  root.appendChild(visual);
  runPoses.forEach((pose, index) => {
    const frame = el("use", { href: `#${id}-${pose.name}`, opacity: index === 0 ? 1 : 0, "data-frame": pose.name });
    const start = index / runPoses.length;
    const end = (index + 1) / runPoses.length;
    const times = [...new Set([0, start, end, 1])].sort((a, b) => a - b);
    frame.appendChild(el("animate", {
      attributeName: "opacity",
      values: times.map((time) => ((time === 1 ? index === 0 : time >= start && time < end) ? 1 : 0)).join(";"),
      keyTimes: times.join(";"),
      calcMode: "discrete",
      dur: `${runFrameSeconds * runPoses.length}s`,
      begin,
      repeatCount: "indefinite",
    }));
    visual.appendChild(frame);
  });
  return root;
}
