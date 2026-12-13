import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { motion, AnimatePresence, useInView } from "framer-motion";
import {
  GraduationCap, Briefcase, Stethoscope, Heart, ArrowRight, Building2, Award,
  BookOpen, CalendarDays, CalendarClock, Quote, Megaphone, Users, Send, MessageCircle, Images,
  MapPin, Phone, Mail, CheckCircle2, Newspaper, Target, Eye, Play, ChevronLeft, ChevronRight, X,
  FileText, Download,
} from "lucide-react";
import { Button } from "../../../components/ui/button";
import { Card } from "../../../components/ui/card";
import { Badge } from "../../../components/ui/badge";
import { Input } from "../../../components/ui/input";
import { FormField, Textarea, Modal, useToast } from "../../components/common.jsx";
import pub from "../../api/publicApi.js";
import { appUrl } from "../../api/crossApp.js";
import { useOrgConfig } from "../../context/OrgConfigContext.jsx";
import { useLang } from "../../context/LanguageContext.jsx";
import { wakeBackend, withRetry } from "../../api/warmup.js";

// ---------------------------------------------------------------------------
// GBSKS NGO landing page. Section order is fixed by design (top → bottom):
//   1. Hero banner SLIDER (multiple CMS slides, auto-rotating, cross-fade)
//   2. Live Impact Counter Bar (AnimatedCounter count-up, 100% CMS-controlled
//      via Super Admin -> Website CMS -> Impact Counters; 4 defaults if empty)
//   3. Three Core Programmes (School / PHCTP / Primary Health Care)
//   3a. Our Services & Welfare Programmes (CMS services collection)
//   4. Notice Board
//   4b. Latest News & Events      (CMS news,    hidden when 0 active items)
//   5. Success Stories            (CMS stories, hidden when 0 active items)
//   5a. Donation Causes           (CMS causes,  hidden when 0 active items)
//   5b. Gallery, then remaining CMS sections (chairman message, blog, FAQ, …)
// Every word comes from GET /api/public/home (+ /news) — nothing is hard-coded.
// All movement is driven by framer-motion so no part of the page looks static.
// ---------------------------------------------------------------------------

const PROJECT_ICON = { school: GraduationCap, training: Briefcase, medical: Stethoscope, general: Heart };

// Icon keys an Impact Counter card may use (Super Admin picks one per card).
const IMPACT_ICON = {
  school: GraduationCap, training: Briefcase, medical: Stethoscope, heart: Heart,
  staff: Users, users: Users, award: Award, building: Building2, donor: Heart, patients: Stethoscope,
  // friendly aliases so any reasonable icon key typed in the CMS still resolves
  graduation: GraduationCap, students: GraduationCap, trainees: Briefcase, course: BookOpen,
  doctor: Stethoscope, hospital: Stethoscope, branch: Building2, branches: Building2,
};
const IMPACT_TINTS = [
  "bg-emerald-600/10 text-emerald-700 dark:text-emerald-400",
  "bg-amber-500/10 text-amber-600 dark:text-amber-400",
  "bg-sky-500/10 text-sky-600 dark:text-sky-400",
  "bg-rose-500/10 text-rose-600 dark:text-rose-400",
];
const IMPACT_ACCENTS = [
  "text-emerald-600 dark:text-emerald-400",
  "text-amber-600 dark:text-amber-400",
  "text-sky-600 dark:text-sky-400",
  "text-rose-600 dark:text-rose-400",
];

// Services & Welfare Programmes — project badge colours + icon resolver. The
// service's own `icon` key wins, then its project's icon, then a heart.
const SERVICE_BADGE = {
  school: "bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300",
  training: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300",
  medical: "bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300",
  general: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300",
};
const serviceIcon = (s) => {
  const key = String(s?.icon || "").trim().toLowerCase();
  return PROJECT_ICON[key] || IMPACT_ICON[key] || PROJECT_ICON[s?.projectKey] || Heart;
};

// Each programme lives in its own standalone app, so its links always jump
// straight to that app's live URL (VITE_*_URL, trailing slash trimmed) — never
// an internal /school or /site/training|medical route.
const SCHOOL_URL = appUrl("school");
const TRAINING_URL = appUrl("training");
const MEDICAL_URL = appUrl("medical");
const isExternalHref = (href) => /^(https?:)?\/\//i.test(String(href || "").trim());

// The three flagship programmes — each opens its own dedicated live app.
const PROGRAMMES = [
  { key: "school", to: SCHOOL_URL, icon: GraduationCap, labelKey: "prog.school", descKey: "prog.school.desc", external: true },
  { key: "training", to: TRAINING_URL, icon: Briefcase, labelKey: "prog.training", descKey: "prog.training.desc", external: true },
  { key: "medical", to: MEDICAL_URL, icon: Stethoscope, labelKey: "prog.medical", descKey: "prog.medical.desc", external: true },
];

// --- Animation primitives --------------------------------------------------

// Scroll-reveal wrapper: fades + lifts its children into view once. Exported so
// the training/medical/transparency pages can reuse the exact same motion.
export function Reveal({ children, delay = 0, className }) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-80px" }}
      transition={{ duration: 0.5, delay, ease: "easeOut" }}
    >
      {children}
    </motion.div>
  );
}

// Splits a counter value into prefix / number / suffix so that numbers typed any
// way in the CMS animate correctly:
//   3100       -> { prefix: "",  target: 3100,  suffix: "" }
//   "3,100+"   -> { prefix: "",  target: 3100,  suffix: "+" }
//   "৳ 1.5M"   -> { prefix: "৳ ", target: 1.5,   suffix: "M", decimals: 1 }
//   "N/A"      -> { text: "N/A" }   (no digits -> shown as-is, not animated)
const COUNTER_RE = /^([^\d\-.,]*?)(-?\d[\d,]*(?:\.\d+)?|-?\.\d+)\s*(.*)$/;
export function parseCounterValue(raw) {
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) return { prefix: "", target: 0, decimals: 0, suffix: "" };
    const dec = String(raw).includes(".") ? String(raw).split(".")[1].length : 0;
    return { prefix: "", target: raw, decimals: Math.min(dec, 2), suffix: "" };
  }
  const str = String(raw ?? "").trim();
  if (!str) return { prefix: "", target: 0, decimals: 0, suffix: "" };
  const m = str.match(COUNTER_RE);
  if (!m) return { text: str };
  const numStr = m[2].replace(/,/g, "");
  const target = parseFloat(numStr);
  if (!Number.isFinite(target)) return { text: str };
  const dec = numStr.includes(".") ? numStr.split(".")[1].length : 0;
  return { prefix: m[1], target, decimals: Math.min(dec, 2), suffix: m[3] };
}

// Animated count-up (Framer Motion `useInView`): the number rolls from 0 up to
// its target — with thousands separators and any prefix / suffix kept — the
// first time the card scrolls into view. If the CMS value later changes it
// glides from what is on screen to the new number. Respects reduced-motion.
export function AnimatedCounter({ value = 0, prefix = "", suffix = "", duration = 1800, className }) {
  const ref = useRef(null);
  const inView = useInView(ref, { once: true, margin: "-40px" });
  const parsed = useMemo(() => parseCounterValue(value), [value]);
  const target = parsed.target ?? 0;
  const decimals = parsed.decimals ?? 0;
  const [display, setDisplay] = useState(0);
  const shown = useRef(0);

  useEffect(() => {
    if (!inView || parsed.text !== undefined) return undefined;
    const reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    if (reduced || duration <= 0 || shown.current === target) {
      shown.current = target;
      setDisplay(target);
      return undefined;
    }
    const from = shown.current;
    const start = performance.now();
    let raf;
    const tick = (now) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 4); // easeOutQuart: fast start, soft landing
      const v = p >= 1 ? target : from + (target - from) * eased;
      shown.current = v;
      setDisplay(v);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [inView, target, duration, parsed.text]);

  if (parsed.text !== undefined) return <span ref={ref} className={className}>{parsed.text}</span>;

  const fmt = (n) => (decimals ? n : Math.round(n)).toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  const pre = parsed.prefix || prefix;
  const suf = parsed.suffix || suffix;
  return (
    <span ref={ref} className={className} aria-label={`${pre}${fmt(target)}${suf}`}>
      {pre}{fmt(display)}{suf}
    </span>
  );
}

// Backwards-compatible alias (still used by the CMS "stats" section and other
// pages) — same behaviour, now with prefix/suffix parsing and easing.
export function CountUp({ value = 0, suffix = "", prefix = "", duration = 1800, className }) {
  return <AnimatedCounter value={value} suffix={suffix} prefix={prefix} duration={duration} className={className} />;
}

// Card hover-lift wrapper (subtle spring so cards feel interactive).
export function HoverLift({ children, className }) {
  return (
    <motion.div className={className} whileHover={{ y: -8 }} transition={{ type: "spring", stiffness: 300, damping: 22 }}>
      {children}
    </motion.div>
  );
}

// --- About image slider (up to 10 images) ----------------------------------
// Auto-playing cross-fade slider with dot/thumbnail controls and a click-to-
// zoom lightbox. Shared by the home page's About section and /site/about.
export function AboutSlider({ images = [] }) {
  const slides = (images || []).filter((i) => i && i.image);
  const [index, setIndex] = useState(0);
  const [lightbox, setLightbox] = useState(null);
  const count = slides.length;

  useEffect(() => {
    if (count <= 1) return undefined;
    const id = setInterval(() => setIndex((i) => (i + 1) % count), 5000);
    return () => clearInterval(id);
  }, [count]);

  useEffect(() => { if (index >= count) setIndex(0); }, [count, index]);

  if (!count) return null;
  const go = (dir) => setIndex((i) => (i + dir + count) % count);
  const active = slides[index] || {};

  return (
    <div>
      <div className="relative isolate aspect-video overflow-hidden rounded-xl border bg-muted">
        <AnimatePresence initial={false}>
          <motion.img
            key={index}
            src={active.image}
            alt={active.caption || ""}
            initial={{ opacity: 0, scale: 1.06 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.7, ease: "easeOut" }}
            onClick={() => setLightbox(active)}
            className="absolute inset-0 h-full w-full cursor-zoom-in object-cover"
          />
        </AnimatePresence>
        {active.caption && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent p-3">
            <span className="text-sm font-medium text-white">{active.caption}</span>
          </div>
        )}
        {count > 1 && (
          <>
            <button type="button" onClick={() => go(-1)} aria-label="Previous image" className="absolute left-3 top-1/2 -translate-y-1/2 inline-flex h-9 w-9 items-center justify-center rounded-full bg-black/40 text-white hover:bg-black/60"><ChevronLeft className="h-5 w-5" /></button>
            <button type="button" onClick={() => go(1)} aria-label="Next image" className="absolute right-3 top-1/2 -translate-y-1/2 inline-flex h-9 w-9 items-center justify-center rounded-full bg-black/40 text-white hover:bg-black/60"><ChevronRight className="h-5 w-5" /></button>
          </>
        )}
      </div>

      {count > 1 && (
        <div className="mt-3">
          <div className="grid grid-cols-5 gap-2 sm:grid-cols-10">
            {slides.map((s, i) => (
              <button key={i} type="button" onClick={() => setIndex(i)} aria-label={`Image ${i + 1}`} className={`aspect-square overflow-hidden rounded-md border-2 transition ${i === index ? "border-emerald-600" : "border-transparent opacity-70 hover:opacity-100"}`}>
                <img src={s.image} alt="" className="h-full w-full object-cover" />
              </button>
            ))}
          </div>
          <div className="mt-2 flex items-center justify-center gap-2">
            {slides.map((_, i) => (
              <button key={i} type="button" onClick={() => setIndex(i)} aria-label={`Go to image ${i + 1}`} className={`h-2 rounded-full transition-all ${i === index ? "w-6 bg-emerald-600" : "w-2 bg-muted-foreground/40 hover:bg-muted-foreground/70"}`} />
            ))}
          </div>
        </div>
      )}

      <AnimatePresence>
        {lightbox && (
          <motion.div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setLightbox(null)}>
            <button type="button" aria-label="Close" className="absolute right-4 top-4 inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/25" onClick={() => setLightbox(null)}><X className="h-5 w-5" /></button>
            <motion.img src={lightbox.image} alt={lightbox.caption || ""} initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} className="max-h-[85vh] max-w-5xl rounded-xl object-contain" onClick={(e) => e.stopPropagation()} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// --- About block -----------------------------------------------------------
// Story + Mission/Vision + leadership message + the image slider. One source
// (GET /api/public/about) feeds both the home section and /site/about.
export function AboutBlock({ about: aboutProp = {} }) {
  const about = aboutProp || {};
  const images = (about.images || []).filter((i) => i && i.image);
  const hasMission = Boolean(about.missionText || about.missionTitle);
  const hasVision = Boolean(about.visionText || about.visionTitle);
  const hasLeadership = Boolean(about.leadershipMessage || about.leadershipName);
  const hasImages = images.length > 0;
  const story = (
    <div className="space-y-4">
      {about.story && <div className="text-muted-foreground leading-relaxed whitespace-pre-line">{about.story}</div>}
      {(hasMission || hasVision) && (
        <div className="grid sm:grid-cols-2 gap-4 pt-2">
          {hasMission && (
            <Card className="p-5">
              <div className="h-10 w-10 rounded-lg bg-emerald-600/10 text-emerald-700 dark:text-emerald-400 flex items-center justify-center mb-3"><Target className="h-5 w-5" /></div>
              <h3 className="font-semibold">{about.missionTitle || "Our Mission"}</h3>
              {about.missionText && <p className="text-sm text-muted-foreground mt-1">{about.missionText}</p>}
            </Card>
          )}
          {hasVision && (
            <Card className="p-5">
              <div className="h-10 w-10 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center mb-3"><Eye className="h-5 w-5" /></div>
              <h3 className="font-semibold">{about.visionTitle || "Our Vision"}</h3>
              {about.visionText && <p className="text-sm text-muted-foreground mt-1">{about.visionText}</p>}
            </Card>
          )}
        </div>
      )}
      {hasLeadership && (
        <Card className="p-5">
          <Quote className="h-6 w-6 text-emerald-600/60 mb-2" />
          {about.leadershipMessage && <p className="text-sm text-muted-foreground italic whitespace-pre-line">{about.leadershipMessage}</p>}
          <div className="mt-4 flex items-center gap-3">
            {about.leadershipPhoto
              ? <img src={about.leadershipPhoto} alt={about.leadershipName || ""} className="h-12 w-12 rounded-full object-cover border" />
              : <div className="h-12 w-12 rounded-full bg-emerald-600/10 text-emerald-700 dark:text-emerald-400 flex items-center justify-center"><Users className="h-5 w-5" /></div>}
            <div className="leading-tight">
              {about.leadershipName && <div className="font-semibold">{about.leadershipName}</div>}
              {about.leadershipTitle && <div className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">{about.leadershipTitle}</div>}
            </div>
          </div>
        </Card>
      )}
    </div>
  );

  // With slider images: text sits cleanly beside the interactive slider.
  // Without any images yet: centre the About text across the full container
  // (and never render an empty gallery box).
  if (!hasImages) {
    return (
      <div className="w-full max-w-none">
        <Card className="w-full max-w-none p-6 md:p-8">{story}</Card>
      </div>
    );
  }
  return (
    <div className="grid lg:grid-cols-2 gap-10 items-start">
      {story}
      <AboutSlider images={images} />
    </div>
  );
}

// --- Gallery grid ----------------------------------------------------------
// A clean 4-column grid of photo cards (image + heading + paragraph). The 8-card
// home preview and the full /site/gallery page share this renderer.
export function GalleryGrid({ items = [], limit = 8 }) {
  const [lightbox, setLightbox] = useState(null);
  const list = limit ? (items || []).slice(0, limit) : (items || []);
  if (!items || items.length === 0) return null;
  return (
    <>
      <div className="grid gap-5 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
        {list.map((it, i) => (
          <Reveal key={it._id || i} delay={(i % 4) * 0.05}>
            <HoverLift className="h-full">
              <Card className="p-0 overflow-hidden h-full flex flex-col">
                <button type="button" onClick={() => setLightbox(it)} className="group block aspect-video overflow-hidden bg-muted">
                  {it.image ? (
                    <img src={it.image} alt={it.title || ""} className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105" />
                  ) : (
                    <span className="flex h-full w-full items-center justify-center text-muted-foreground"><Images className="h-8 w-8" /></span>
                  )}
                </button>
                <div className="p-4 flex-1">
                  {it.title && <h3 className="font-semibold line-clamp-2">{it.title}</h3>}
                  {it.text && <p className="text-sm text-muted-foreground mt-1 line-clamp-3">{it.text}</p>}
                </div>
              </Card>
            </HoverLift>
          </Reveal>
        ))}
      </div>
      <AnimatePresence>
        {lightbox && (
          <motion.div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setLightbox(null)}>
            <button type="button" aria-label="Close" className="absolute right-4 top-4 inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/25" onClick={() => setLightbox(null)}><X className="h-5 w-5" /></button>
            <motion.div className="w-full max-w-4xl" initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} onClick={(e) => e.stopPropagation()}>
              {lightbox.image && <img src={lightbox.image} alt={lightbox.title || ""} className="max-h-[80vh] w-full rounded-xl object-contain" />}
              {lightbox.title && <p className="mt-3 text-center font-medium text-white">{lightbox.title}</p>}
              {lightbox.text && <p className="mt-1 text-center text-sm text-white/80">{lightbox.text}</p>}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

// --- Hero slider -----------------------------------------------------------

function HeroSlider({ slides, org, page, t }) {
  const [index, setIndex] = useState(0);
  const count = slides.length;

  useEffect(() => {
    if (count <= 1) return undefined;
    const id = setInterval(() => setIndex((i) => (i + 1) % count), 6000);
    return () => clearInterval(id);
  }, [count]);

  const go = (dir) => setIndex((i) => (i + dir + count) % count);
  const active = slides[index] || {};

  return (
    <section className="relative isolate overflow-hidden bg-slate-900 text-white">
      {/* Cross-fading slide backgrounds */}
      <AnimatePresence initial={false}>
        <motion.div
          key={index}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 1, ease: "easeOut" }}
          className="absolute inset-0"
        >
          {active.image && <img src={active.image} alt="" className="h-full w-full object-cover" />}
        </motion.div>
      </AnimatePresence>
      <div className="absolute inset-0 bg-gradient-to-br from-slate-950/45 via-slate-900/25 to-slate-950/45" />

      <div className="relative mx-auto max-w-7xl px-4 py-20 md:py-28">
        <div className="max-w-3xl">
          <AnimatePresence mode="wait">
            <motion.div
              key={index}
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -16 }}
              transition={{ duration: 0.6, ease: "easeOut" }}
            >
              <Badge className="bg-emerald-600 text-white border-0 mb-4 shadow-sm">{page?.hero?.eyebrow || "GLORY BANDHU-PROTIM SAMAJ KALLAYAN SANGSTHA (GBSKS)"}</Badge>
              <h1 className="text-3xl md:text-5xl font-extrabold leading-tight text-white [text-shadow:0_2px_12px_rgba(2,6,23,0.65)]">
                {active.heading || page.title || org.name}
              </h1>
              <p className="mt-4 text-base md:text-lg text-slate-100 max-w-2xl [text-shadow:0_1px_8px_rgba(2,6,23,0.6)]">
                {active.subheading || org.about}
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                {active.ctaLabel ? (
                  <Button asChild size="lg" className="bg-emerald-600 text-white hover:bg-emerald-700">
                    <a href={active.ctaLink || "#programmes"}>{active.ctaLabel} <ArrowRight className="h-4 w-4" /></a>
                  </Button>
                ) : (
                  <Button asChild size="lg" className="bg-emerald-600 text-white hover:bg-emerald-700">
                    <a href="#programmes">{t("home.heroCta1")} <ArrowRight className="h-4 w-4" /></a>
                  </Button>
                )}
                <Button asChild size="lg" className="bg-amber-500 text-slate-900 hover:bg-amber-400">
                  <Link to="/site/donate"><Heart className="h-4 w-4" /> {t("home.heroCta2")}</Link>
                </Button>
              </div>
            </motion.div>
          </AnimatePresence>

          {count > 1 && (
            <div className="mt-10 flex items-center gap-2">
              {slides.map((_, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setIndex(i)}
                  aria-label={`Go to slide ${i + 1}`}
                  className={`h-2.5 rounded-full transition-all ${i === index ? "w-8 bg-emerald-400" : "w-2.5 bg-white/40 hover:bg-white/70"}`}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      {count > 1 && (
        <>
          <button
            type="button"
            onClick={() => go(-1)}
            aria-label="Previous slide"
            className="absolute left-3 top-1/2 -translate-y-1/2 hidden sm:inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/25 border border-white/20"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => go(1)}
            aria-label="Next slide"
            className="absolute right-3 top-1/2 -translate-y-1/2 hidden sm:inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/25 border border-white/20"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </>
      )}
    </section>
  );
}

// --- Loading skeletons -----------------------------------------------------
// A shimmering placeholder that mirrors the real page (hero banner, stats bar,
// content cards) plus a branded pulse loader. Shown only during the initial
// warm-up so a cold Render backend never shows a blank "Loading website…".
function Skeleton({ className }) {
  return (
    <div className={`relative overflow-hidden ${className || ""}`}>
      <div className="absolute inset-0 -translate-x-full animate-shimmer bg-gradient-to-r from-transparent via-white/50 to-transparent dark:via-white/20" />
    </div>
  );
}

function BrandPulse({ slow = false }) {
  return (
    <div className="mt-12 flex items-center gap-3" role="status" aria-live="polite">
      <span className="relative inline-flex h-10 w-10 items-center justify-center">
        <span className="absolute inset-0 rounded-full bg-emerald-500/40 animate-ping" />
        <span className="absolute inset-0 rounded-full border-2 border-white/25 border-t-emerald-400 animate-spin" />
        <span className="relative h-3 w-3 rounded-full bg-emerald-400" />
      </span>
      <span className="text-sm font-medium text-slate-200">
        {slow ? "Waking up the server… the first visit can take up to 30 seconds. Please wait, no need to reload." : "Loading website…"}
      </span>
    </div>
  );
}

function HomeSkeleton({ slow = false }) {
  return (
    <div className="min-h-screen" aria-busy="true" aria-label="Loading website">
      {/* Hero banner placeholder */}
      <section className="relative isolate overflow-hidden bg-slate-900 text-white">
        <div className="absolute inset-0 bg-gradient-to-br from-slate-950/95 via-emerald-900/85 to-slate-900/90" />
        <div className="relative mx-auto max-w-7xl px-4 py-20 md:py-28">
          <div className="max-w-3xl space-y-5">
            <Skeleton className="h-6 w-40 rounded-full bg-white/15" />
            <Skeleton className="h-11 w-full max-w-2xl rounded-lg bg-white/15" />
            <Skeleton className="h-11 w-3/4 rounded-lg bg-white/15" />
            <Skeleton className="h-4 w-2/3 rounded bg-white/10" />
            <div className="flex flex-wrap gap-3 pt-4">
              <Skeleton className="h-12 w-36 rounded-md bg-white/15" />
              <Skeleton className="h-12 w-36 rounded-md bg-white/15" />
            </div>
          </div>
          <BrandPulse slow={slow} />
        </div>
      </section>

      {/* Stats counter placeholders */}
      <section className="border-b bg-muted/40">
        <div className="mx-auto max-w-7xl px-4 py-10">
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <Card key={i} className="p-5">
                <Skeleton className="mb-3 h-6 w-6 rounded-lg bg-muted" />
                <Skeleton className="mb-2 h-8 w-20 rounded bg-muted" />
                <Skeleton className="h-3 w-24 rounded bg-muted" />
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* Content card skeletons */}
      <section>
        <div className="mx-auto max-w-7xl space-y-12 px-4 py-14">
          <div className="mx-auto max-w-md space-y-3 text-center">
            <Skeleton className="mx-auto h-5 w-32 rounded-full bg-muted" />
            <Skeleton className="mx-auto h-8 w-64 rounded bg-muted" />
          </div>
          <div className="grid gap-5 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <Card key={i} className="overflow-hidden p-0">
                <Skeleton className="aspect-video w-full bg-muted" />
                <div className="space-y-2 p-4">
                  <Skeleton className="h-4 w-3/4 rounded bg-muted" />
                  <Skeleton className="h-3 w-full rounded bg-muted" />
                  <Skeleton className="h-3 w-5/6 rounded bg-muted" />
                </div>
              </Card>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}

export default function HomePage() {
  const { money, date, org: orgCfg } = useOrgConfig();
  const { t } = useLang();
  const [data, setData] = useState(null);
  const [allNews, setAllNews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [slow, setSlow] = useState(false);
  const [failed, setFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  // Cold-start handling (Render free tier needs ~20-30s to wake up):
  //   • wakeBackend() pings the server immediately,
  //   • /home and /news retry automatically (3 retries, exponential backoff),
  //   • the skeleton stays up (with a "waking up" message after 3.5s) until the
  //     first real response arrives — so nobody has to press F5.
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setFailed(false);
    setSlow(false);
    wakeBackend();
    const slowId = setTimeout(() => { if (alive) setSlow(true); }, 3500);

    const retryOpts = { retries: 3, baseDelay: 1500 };
    Promise.all([
      withRetry(() => pub.get("/home", { timeout: 35000 }).then((r) => r.data), retryOpts).catch(() => null),
      // A fuller news list so the Notice Board and News & Events columns each
      // have enough rows (the /home payload only carries the latest four).
      // panel=public → only Public Website (Global) notices, never other panels.
      withRetry(() => pub.get("/news", { params: { panel: "public" }, timeout: 35000 }).then((r) => r.data?.items || []), retryOpts).catch(() => []),
    ])
      .then(([home, news]) => {
        if (!alive) return;
        setData(home);
        setAllNews(news);
        setFailed(!home);
      })
      .finally(() => {
        clearTimeout(slowId);
        if (alive) setLoading(false);
      });
    return () => { alive = false; clearTimeout(slowId); };
  }, [reloadKey]);

  // CMS blocks that are NOT one of the fixed sections above. `stats` and
  // `services` are dropped because the Impact Bar and the Services &
  // Welfare Programmes grid already render the very same data.
  const sections = useMemo(
    () => [...(data?.page?.sections || [])]
      .filter((s) => s.isActive !== false && s.type !== "stats" && s.type !== "services" && s.type !== "about" && s.type !== "gallery")
      .sort((a, b) => (a.order || 0) - (b.order || 0)),
    [data],
  );

  // Keep the animated skeleton on screen until the first response (or the last
  // retry) completes, so the visitor never sees an empty page.
  if (loading) return <HomeSkeleton slow={slow} />;

  const {
    page = {},
    stats = {},
    services = [],
    news = [],
    stories = [],
    causes = [],
    impactCounters = [],
    about: aboutRaw = null,
    gallery: galleryRaw = null,
  } = data || {};
  // Use the CMS organization when present, else the OrgConfig profile, so the
  // hero and sections still render during a cold start.
  const org = data?.organization || orgCfg || {};
  // The API returns `about: null` / `gallery: null` until content exists, so
  // normalize both to safe empty values before anything reads them.
  const about = aboutRaw || {};
  const gallery = Array.isArray(galleryRaw) ? galleryRaw : [];
  const hero = page.hero || {};

  // Hero slides: prefer the CMS slider (capped at 5 background images), else
  // fall back to the single hero fields so a fresh install still renders.
  const cmsSlides = (hero.slides || []).filter((s) => s && (s.image || s.heading || s.subheading)).slice(0, 5);
  const slides = cmsSlides.length
    ? cmsSlides
    : [{ image: hero.image, heading: hero.heading, subheading: hero.subheading, ctaLabel: hero.ctaLabel, ctaLink: hero.ctaLink }];

  // About content — use the CMS singleton when populated, else fall back to the
  // org profile's short "about" text so the section is never empty.
  const hasAbout = Boolean(about.story || about.missionText || about.visionText || about.leadershipMessage || (about.images || []).length);
  const aboutBlock = hasAbout
    ? about
    : { heading: about.heading || "About GBSKS", subheading: about.subheading, story: org.about };

  // Impact cards — 100% controlled by Super Admin -> Website CMS -> Impact
  // Counters (add / edit / delete / reorder; each card has label, icon, value and
  // suffix). Only when NO active counter exists yet do the 4 default cards show.
  const cmsCounters = (Array.isArray(impactCounters) ? impactCounters : [])
    .filter((c) => c && c.isActive !== false && c.label)
    .sort((a, b) => (a.order || 0) - (b.order || 0));
  const impactCards = cmsCounters.length
    ? cmsCounters
    : [
        { label: "Total Branches (All Projects)", icon: "building", value: stats.branches || 0 },
        { label: "Graduated School Students", icon: "school", value: stats.students || 0 },
        { label: "Training Course Graduates", icon: "training", value: stats.trainees || 0 },
        { label: "Total Patients Served", icon: "patients", value: stats.patients || 0 },
      ];

  // Notice Board = notices from the panel-scoped /news feed (public panel only).
  const newsItems = allNews.length ? allNews : news;
  const notices = newsItems.filter((n) => String(n.category || "").toLowerCase() === "notice");

  // Latest News & Events — active CMS items from homeData.news (topped up by the
  // /news feed so a notice among the latest four never crowds them out). Notices
  // live on the Notice Board; items targeted only at other panels are skipped.
  const seenNews = new Set();
  const latestNews = [...(Array.isArray(news) ? news : []), ...allNews]
    .filter((n) => {
      const key = n?._id || n?.slug;
      if (!n || !n.title || n.isActive === false || seenNews.has(key)) return false;
      seenNews.add(key);
      if (String(n.category || "").toLowerCase() === "notice") return false;
      const panels = Array.isArray(n.targetPanels) ? n.targetPanels : [];
      return panels.length === 0 || panels.includes("public");
    })
    .sort((a, b) => new Date(b.publishedAt || 0) - new Date(a.publishedAt || 0))
    .slice(0, 6);

  // Active success stories / donation causes (hidden entirely when none).
  const activeStories = (Array.isArray(stories) ? stories : []).filter((s) => s && s.isActive !== false && (s.story || s.title)).slice(0, 6);
  const activeCauses = (Array.isArray(causes) ? causes : []).filter((c) => c && c.isActive !== false && c.title).slice(0, 6);
  const fmtMoney = (v) => (money ? money(v) : `৳ ${Number(v || 0).toLocaleString("en-US")}`);

  // Active CMS services (GET /api/public/home -> services) for the "Our
  // Services & Welfare Programmes" grid. Inactive / untitled entries are skipped.
  const activeServices = (Array.isArray(services) ? services : []).filter((s) => s && s.isActive !== false && s.title);
  const serviceProjectLabel = (key) => (
    key === "school" ? t("prog.school")
      : key === "training" ? t("prog.training")
      : key === "medical" ? t("prog.medical")
      : "General"
  );

  // Programme description: prefer the CMS service copy, else the dictionary.
  const programmeDesc = (key, fallbackKey) =>
    services.find((s) => s.projectKey === key && s.description)?.description || t(fallbackKey);

  return (
    <div>
      {failed && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 dark:bg-amber-900/20 dark:text-amber-200 dark:border-amber-800">
          <div className="mx-auto max-w-7xl px-4 py-3 flex flex-wrap items-center justify-center gap-3 text-sm">
            <span>The server is still starting up, so some live content could not load.</span>
            <Button size="sm" variant="outline" onClick={() => setReloadKey((k) => k + 1)}>Try again</Button>
          </div>
        </div>
      )}
      {/* 1. Hero banner slider — multiple dynamic CMS slides, auto-rotating. */}
      <HeroSlider slides={slides} org={org} page={page} t={t} />

      {/* 2. Live Impact Counter Bar — 100% CMS-controlled cards (Impact Counters
             tab) with a smooth AnimatedCounter count-up when scrolled into view. */}
      <section className="border-b bg-muted/40">
        <div className="mx-auto max-w-7xl px-4 py-10">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {impactCards.map((c, i) => {
              const Icon = IMPACT_ICON[String(c.icon || "").trim().toLowerCase()] || Building2;
              return (
                <Reveal key={c._id || c.label || i} delay={i * 0.07} className="h-full">
                  <HoverLift className="h-full">
                    <Card className="p-5 h-full">
                      <div className={`mb-3 flex h-11 w-11 items-center justify-center rounded-xl ${IMPACT_TINTS[i % IMPACT_TINTS.length]}`}>
                        <Icon className="h-6 w-6" />
                      </div>
                      <div className="text-3xl md:text-4xl font-extrabold tabular-nums">
                        <AnimatedCounter value={c.value} prefix={c.prefix || ""} suffix={c.suffix || ""} />
                      </div>
                      <div className="text-sm text-muted-foreground mt-1">{c.label}</div>
                    </Card>
                  </HoverLift>
                </Reveal>
              );
            })}
          </div>
        </div>
      </section>

      {/* 3. Three Core Programmes — animated cards linking to the 3 live apps. */}
      <section id="programmes" className="scroll-mt-20">
        <div className="mx-auto max-w-7xl px-4 py-14">
          <Reveal className="text-center mb-8">
            <p className="text-sm font-medium text-emerald-600 dark:text-emerald-400">{t("home.programmesSub")}</p>
            <h2 className="text-2xl md:text-3xl font-bold">{t("home.programmes")}</h2>
          </Reveal>
          <div className="grid gap-5 md:grid-cols-3">
            {PROGRAMMES.map((p, i) => (
              <Reveal key={p.key} delay={i * 0.08}>
                <HoverLift className="h-full">
                  <Card className="flex flex-col p-6 h-full">
                    <div className="h-12 w-12 rounded-xl bg-emerald-600/10 text-emerald-700 dark:text-emerald-400 flex items-center justify-center mb-4">
                      <p.icon className="h-6 w-6" />
                    </div>
                    <h3 className="font-semibold text-lg">{t(p.labelKey)}</h3>
                    <p className="text-sm text-muted-foreground mt-2 flex-1">{programmeDesc(p.key, p.descKey)}</p>
                    <Button asChild className="mt-5 bg-emerald-600 text-white hover:bg-emerald-700">
                      {p.external
                        ? <a href={p.to}>{t("home.viewProject")} <ArrowRight className="h-4 w-4" /></a>
                        : <Link to={p.to}>{t("home.viewProject")} <ArrowRight className="h-4 w-4" /></Link>}
                    </Button>
                  </Card>
                </HoverLift>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* 3a. Our Services & Welfare Programmes — every active item of the CMS
             services collection (icon, title, project badge, description and a
             link button). Hidden until at least one service exists. */}
      {activeServices.length > 0 && (
        <section id="services" className="scroll-mt-20 border-t">
          <div className="mx-auto max-w-7xl px-4 py-14">
            <Reveal className="text-center mb-8">
              <p className="text-sm font-medium text-emerald-600 dark:text-emerald-400">What we do</p>
              <h2 className="text-2xl md:text-3xl font-bold">Our Services &amp; Welfare Programmes</h2>
            </Reveal>
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {activeServices.map((s, i) => {
                const Icon = serviceIcon(s);
                const projectKey = SERVICE_BADGE[s.projectKey] ? s.projectKey : "general";
                const href = s.link ? cmsLink(s.link) : "";
                return (
                  <Reveal key={s._id || s.title || i} delay={(i % 3) * 0.07}>
                    <HoverLift className="h-full">
                      <Card className="flex flex-col p-6 h-full">
                        <div className="flex items-start justify-between gap-3 mb-4">
                          <div className="h-12 w-12 rounded-xl bg-emerald-600/10 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                            <Icon className="h-6 w-6" />
                          </div>
                          <Badge variant="secondary" className={`border-0 ${SERVICE_BADGE[projectKey]}`}>
                            {serviceProjectLabel(projectKey)}
                          </Badge>
                        </div>
                        <h3 className="font-semibold text-lg">{s.title}</h3>
                        {s.description && <p className="text-sm text-muted-foreground mt-2 flex-1 line-clamp-4">{s.description}</p>}
                        {href && (
                          <Button asChild variant="outline" className="mt-5 self-start">
                            {isExternalHref(href)
                              ? <a href={href}>Learn more <ArrowRight className="h-4 w-4" /></a>
                              : <Link to={href}>Learn more <ArrowRight className="h-4 w-4" /></Link>}
                          </Button>
                        )}
                      </Card>
                    </HoverLift>
                  </Reveal>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* 3b. About GBSKS — story, mission/vision, leadership message and an
             image slider (up to 10 images). Fed by the About CMS singleton. */}
      <section id="about" className="scroll-mt-20 border-b bg-muted/40">
        <div className="mx-auto max-w-7xl px-4 py-14">
          <Reveal className="text-center mx-auto max-w-3xl mb-8">
            <p className="text-sm font-medium text-emerald-600 dark:text-emerald-400 text-center mx-auto">{aboutBlock.subheading || "Who we are"}</p>
            <h2 className="text-2xl md:text-3xl font-bold text-center mx-auto">{aboutBlock.heading || "About GBSKS"}</h2>
          </Reveal>
          <AboutBlock about={aboutBlock} />
          <div className="mt-8 text-center">
            <Button asChild variant="outline"><Link to="/site/about">Learn more <ArrowRight className="h-4 w-4" /></Link></Button>
          </div>
        </div>
      </section>

      {/* 4. Notice Board — live notices for the public panel. */}
      <section className="bg-muted/40 border-y">
        <div className="mx-auto max-w-4xl px-4 py-14">
          <Reveal>
            <div>
              <div className="flex items-center gap-2 mb-5">
                <Megaphone className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                <h2 className="text-2xl font-bold">{t("home.noticeBoard")}</h2>
              </div>
              {notices.length === 0 ? (
                <Card className="p-6 text-sm text-muted-foreground">{t("home.noticesEmpty")}</Card>
              ) : (
                <Card className="divide-y">
                  {notices.slice(0, 5).map((n) => (
                    <div key={n._id} className="flex items-center gap-3 p-4">
                      <div className="h-9 w-9 rounded-lg bg-emerald-600/10 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                        <Megaphone className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="font-medium truncate">{n.title}</p>
                        <span className="text-xs text-muted-foreground">{date(n.publishedAt)}</span>
                      </div>
                      <Link to={`/site/news/${n.slug}`} className="text-sm font-medium text-emerald-700 dark:text-emerald-400 hover:underline shrink-0">
                        View
                      </Link>
                    </div>
                  ))}
                </Card>
              )}
            </div>
          </Reveal>
        </div>
      </section>

      {/* 4b. Latest News & Events — every active item added under CMS -> News &
             Events. Hidden automatically while there are 0 active items. */}
      {latestNews.length > 0 && (
        <section id="news" className="scroll-mt-20">
          <div className="mx-auto max-w-7xl px-4 py-14">
            <Reveal className="text-center mb-8">
              <p className="text-sm font-medium text-emerald-600 dark:text-emerald-400">Stay updated</p>
              <h2 className="text-2xl md:text-3xl font-bold">Latest News &amp; Events</h2>
            </Reveal>
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {latestNews.map((n, i) => (
                <Reveal key={n._id || n.slug || i} delay={(i % 3) * 0.07} className="h-full">
                  <HoverLift className="h-full">
                    <Link to={`/site/news/${n.slug}`} className="block h-full">
                      <Card className="flex h-full flex-col overflow-hidden p-0">
                        <div className="group aspect-video overflow-hidden bg-muted">
                          {n.image ? (
                            <img src={n.image} alt={n.title} loading="lazy" className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105" />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-emerald-600/20 to-slate-900/20">
                              <Newspaper className="h-10 w-10 text-emerald-700 dark:text-emerald-400" />
                            </div>
                          )}
                        </div>
                        <div className="flex flex-1 flex-col p-5">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                            <Badge variant="secondary" className="capitalize">{n.category || "news"}</Badge>
                            <CalendarDays className="h-3.5 w-3.5" />
                            <span>{date(n.publishedAt)}</span>
                          </div>
                          <h3 className="mt-2 font-semibold line-clamp-2">{n.title}</h3>
                          {n.excerpt && <p className="mt-1 flex-1 text-sm text-muted-foreground line-clamp-3">{n.excerpt}</p>}
                          <span className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-emerald-700 dark:text-emerald-400">
                            Read more <ArrowRight className="h-4 w-4" />
                          </span>
                        </div>
                      </Card>
                    </Link>
                  </HoverLift>
                </Reveal>
              ))}
            </div>
            <div className="mt-8 text-center">
              <Button asChild variant="outline"><Link to="/site/news">All news &amp; events <ArrowRight className="h-4 w-4" /></Link></Button>
            </div>
          </div>
        </section>
      )}

      {/* 5. Success Stories — CMS-authored community impact cards. Hidden
             automatically while there are 0 active stories. */}
      {activeStories.length > 0 && (
        <section id="stories" className="scroll-mt-20 bg-muted/40 border-y">
          <div className="mx-auto max-w-7xl px-4 py-14">
            <Reveal className="text-center mb-8">
              <p className="text-sm font-medium text-emerald-600 dark:text-emerald-400">Voices of impact</p>
              <h2 className="text-2xl md:text-3xl font-bold">{t("home.successStories")}</h2>
            </Reveal>
            <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
              {activeStories.map((s, i) => (
                <Reveal key={s._id || s.title || i} delay={(i % 3) * 0.07} className="h-full">
                  <HoverLift className="h-full">
                    <Card className="p-6 flex flex-col h-full">
                      <Quote className="h-6 w-6 text-emerald-600/60 mb-3" />
                      <p className="text-sm text-muted-foreground flex-1 whitespace-pre-line line-clamp-6">{s.story}</p>
                      <div className="mt-4 flex items-center gap-3">
                        {s.photo ? (
                          <img src={s.photo} alt={s.personName || s.title} loading="lazy" className="h-12 w-12 rounded-full border object-cover" />
                        ) : (
                          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-600/10 text-emerald-700 dark:text-emerald-400">
                            <Award className="h-5 w-5" />
                          </div>
                        )}
                        <div className="min-w-0 leading-tight">
                          <div className="truncate text-sm font-semibold">{s.personName || s.title}</div>
                          {s.title && s.personName && <div className="truncate text-xs text-muted-foreground">{s.title}</div>}
                        </div>
                      </div>
                    </Card>
                  </HoverLift>
                </Reveal>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* 5a. Donation Causes — active CMS causes with a live progress bar.
             Hidden automatically while there are 0 active causes. */}
      {activeCauses.length > 0 && (
        <section id="causes" className="scroll-mt-20">
          <div className="mx-auto max-w-7xl px-4 py-14">
            <Reveal className="text-center mb-8">
              <p className="text-sm font-medium text-emerald-600 dark:text-emerald-400">Make a difference</p>
              <h2 className="text-2xl md:text-3xl font-bold">Donation Causes</h2>
            </Reveal>
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {activeCauses.map((c, i) => {
                const goal = Number(c.targetAmount) || 0;
                const raised = Number(c.collectedAmount) || 0;
                const pct = goal > 0 ? Math.min(100, Math.round((raised / goal) * 100)) : 0;
                return (
                  <Reveal key={c._id || c.title || i} delay={(i % 3) * 0.07} className="h-full">
                    <HoverLift className="h-full">
                      <Card className="flex h-full flex-col overflow-hidden p-0">
                        <div className="group aspect-video overflow-hidden bg-muted">
                          {c.image ? (
                            <img src={c.image} alt={c.title} loading="lazy" className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105" />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-rose-500/20 to-amber-500/20">
                              <Heart className="h-10 w-10 text-rose-600 dark:text-rose-400" />
                            </div>
                          )}
                        </div>
                        <div className="flex flex-1 flex-col p-5">
                          <h3 className="font-semibold text-lg line-clamp-2">{c.title}</h3>
                          {c.description && <p className="mt-1 flex-1 text-sm text-muted-foreground line-clamp-3">{c.description}</p>}
                          {(goal > 0 || raised > 0) && (
                            <div className="mt-4">
                              {goal > 0 && (
                                <div className="h-2 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
                                  <motion.div
                                    className="h-full rounded-full bg-emerald-600"
                                    initial={{ width: 0 }}
                                    whileInView={{ width: `${pct}%` }}
                                    viewport={{ once: true }}
                                    transition={{ duration: 1.1, ease: "easeOut", delay: 0.15 }}
                                  />
                                </div>
                              )}
                              <div className="mt-2 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                                <span>Raised <b className="text-foreground">{fmtMoney(raised)}</b></span>
                                {goal > 0 && <span>{pct}% of {fmtMoney(goal)}</span>}
                              </div>
                            </div>
                          )}
                          <Button asChild className="mt-5 bg-emerald-600 text-white hover:bg-emerald-700">
                            <Link to="/site/donate"><Heart className="h-4 w-4" /> Donate now</Link>
                          </Button>
                        </div>
                      </Card>
                    </HoverLift>
                  </Reveal>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* 5b. Photo Gallery — 4-column grid showing the latest 8 CMS photos
             (image + heading + paragraph), each clickable for a lightbox view.
             Hidden entirely until at least one photo is added from the CMS. */}
      {gallery.length > 0 && (
        <section id="gallery" className="scroll-mt-20 bg-muted/40 border-y">
          <div className="mx-auto max-w-7xl px-4 py-14">
            <Reveal className="text-center mb-8">
              <p className="text-sm font-medium text-emerald-600 dark:text-emerald-400">Moments &amp; memories</p>
              <h2 className="text-2xl md:text-3xl font-bold">Gallery</h2>
            </Reveal>
            <GalleryGrid items={gallery} limit={8} />
            {gallery.length > 8 && (
              <div className="mt-8 text-center">
                <Button asChild variant="outline"><Link to="/site/gallery">View all photos <ArrowRight className="h-4 w-4" /></Link></Button>
              </div>
            )}
          </div>
        </section>
      )}

      {/* 6. Remaining CMS sections (chairman message, mission, gallery, blog…) */}
      {sections.map((section, i) => (
        <Reveal key={section.key || section.title || i}>
          <CmsSection section={section} stats={stats} services={services} news={newsItems} org={org} money={money} date={date} />
        </Reveal>
      ))}
    </div>
  );
}

// --- helpers ---------------------------------------------------------------

function feeOf(course, money) {
  const fee = course.feeOptions?.total ?? course.feeOptions?.admission ?? null;
  if (!fee) return null;
  return money ? money(fee) : `৳ ${Number(fee).toLocaleString("en-US")}`;
}

// Live landing URLs for the three programmes (each is its own standalone app).
const PROGRAMME_LANDING = { school: SCHOOL_URL, training: TRAINING_URL, medical: MEDICAL_URL };

// Resolve a CMS-authored link to a real route:
//   • external URLs are returned unchanged;
//   • legacy programme links (/projects/school|training|medical) and the retired
//     /school and /site/training|medical routes jump to the live app URLs;
//   • other /site and /verify links are returned unchanged;
//   • everything else is treated as relative to the public site (/site/...).
export function cmsLink(link, fallback = "/site") {
  if (!link) return fallback;
  const l = String(link).trim();
  if (/^(https?:)?\/\//i.test(l)) return l;
  const m = l.match(/^\/?projects\/(school|training|medical)(\/)?$/i);
  if (m) return PROGRAMME_LANDING[m[1].toLowerCase()];
  if (/^\/school(\/|$|\?)/.test(l)) return SCHOOL_URL;
  if (/^\/site\/training(\/|$|\?)/.test(l)) return TRAINING_URL;
  if (/^\/site\/medical(\/|$|\?)/.test(l)) return MEDICAL_URL;
  if (/^\/(site|verify)(\/|$|\?)/.test(l)) return l;
  return `/site${l.startsWith("/") ? l : `/${l}`}`;
}

// Turn a YouTube / Vimeo watch link into an embeddable player URL (else "").
function embedUrl(url) {
  const u = String(url || "");
  const yt = u.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/))([\w-]{11})/);
  if (yt) return `https://www.youtube.com/embed/${yt[1]}`;
  const vm = u.match(/vimeo\.com\/(\d+)/);
  if (vm) return `https://player.vimeo.com/video/${vm[1]}`;
  return "";
}
const isVideoLink = (link) => /youtu|vimeo|\.mp4|video|\/videos?\//i.test(String(link || ""));

export function Section({ title, subtitle, muted, action, centered = false, children }) {
  return (
    <section className={muted ? "bg-muted/40 border-y" : ""}>
      <div className="mx-auto max-w-7xl px-4 py-14">
        {centered ? (
          // Same header treatment as the "Donation Causes" section.
          <div className="text-center mx-auto max-w-3xl mb-8">
            {subtitle && <p className="text-sm font-medium text-emerald-600 dark:text-emerald-400 text-center mx-auto">{subtitle}</p>}
            <h2 className="text-2xl md:text-3xl font-bold text-center mx-auto">{title}</h2>
            {action && (
              <div className="mt-4">
                <Button asChild variant="outline"><Link to={action.to}>{action.label} <ArrowRight className="h-4 w-4" /></Link></Button>
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
            <div>
              {subtitle && <p className="text-sm font-medium text-primary">{subtitle}</p>}
              <h2 className="text-2xl font-bold">{title}</h2>
            </div>
            {action && <Button asChild variant="outline"><Link to={action.to}>{action.label} <ArrowRight className="h-4 w-4" /></Link></Button>}
          </div>
        )}
        {children}
      </div>
    </section>
  );
}

export function CmsSection({ section, stats = {}, services = [], org = {}, courses = [], doctors = [], news = [], money, date }) {
  // All hooks must run unconditionally at the top of the component, before the
  // per-type early returns below.
  const toast = useToast();
  const [openArticle, setOpenArticle] = useState(null);
  const [galleryFilter, setGalleryFilter] = useState("all");
  const [lightbox, setLightbox] = useState(null);
  const [contact, setContact] = useState({ name: "", phone: "", email: "", message: "" });
  const [contactSaving, setContactSaving] = useState(false);
  const [contactDone, setContactDone] = useState(false);
  const [faqOpen, setFaqOpen] = useState(null);
  const fmtDate = date || ((v) => (v ? new Date(v).toLocaleDateString() : ""));

  const sendContact = async (e) => {
    e.preventDefault();
    if (!contact.name || !contact.message) { toast.error("Name and message are required."); return; }
    setContactSaving(true);
    try {
      await pub.post("/contact", contact);
      setContactDone(true);
      setContact({ name: "", phone: "", email: "", message: "" });
      toast.success("Message sent. We'll get back to you soon.");
    } catch (err) {
      toast.error(err?.response?.data?.message || "Could not send the message. Please try again.");
    } finally {
      setContactSaving(false);
    }
  };

  if (section.type === "courses") {
    return (
      <Section title={section.title} subtitle={section.subtitle} action={{ to: "/site/courses", label: "View all courses" }}>
        {section.body && <p className="text-muted-foreground mb-5 max-w-3xl">{section.body}</p>}
        {courses.length === 0 ? (
          <p className="text-muted-foreground">Courses will appear here once the training admin publishes them.</p>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {courses.slice(0, 9).map((c) => (
              <HoverLift key={c._id} className="h-full">
                <Card className="p-5 flex flex-col h-full">
                  <BookOpen className="h-6 w-6 text-emerald-700 dark:text-emerald-400 mb-3" />
                  <h3 className="font-semibold">{c.title}</h3>
                  <p className="text-xs text-muted-foreground mt-1">{c.code}</p>
                  {c.description && <p className="text-sm text-muted-foreground mt-2 flex-1 line-clamp-3">{c.description}</p>}
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {c.durationMonths ? <Badge variant="secondary">{c.durationMonths} months</Badge> : null}
                    {c.level ? <Badge variant="outline" className="capitalize">{c.level}</Badge> : null}
                    {feeOf(c, money) ? <span className="text-sm font-medium text-emerald-700 dark:text-emerald-400">{feeOf(c, money)}</span> : null}
                  </div>
                  <Button asChild size="sm" className="mt-4 w-full">
                    <Link to={`/site/apply?type=training-enrollment&project=training&courseId=${c._id}`}>
                      Apply for this course <ArrowRight className="h-4 w-4" />
                    </Link>
                  </Button>
                </Card>
              </HoverLift>
            ))}
          </div>
        )}
      </Section>
    );
  }

  if (section.type === "doctors") {
    return (
      <Section title={section.title} subtitle={section.subtitle} action={{ to: "/site/doctors", label: "All doctors" }}>
        {section.body && <p className="text-muted-foreground mb-5 max-w-3xl">{section.body}</p>}
        {doctors.length === 0 ? (
          <p className="text-muted-foreground">Doctors will appear here once published by the medical admin.</p>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {doctors.slice(0, 8).map((d) => (
              <HoverLift key={d._id} className="h-full">
                <Card className="p-5 text-center flex flex-col h-full">
                  <div className="h-14 w-14 rounded-full bg-rose-600/10 text-rose-700 dark:text-rose-400 flex items-center justify-center mx-auto mb-3">
                    <Stethoscope className="h-7 w-7" />
                  </div>
                  <h3 className="font-semibold">{d.name}</h3>
                  <p className="text-sm text-muted-foreground">{d.specialization}</p>
                  {d.qualification && <p className="text-xs text-muted-foreground mt-0.5">{d.qualification}</p>}
                  {d.consultationFee ? <p className="mt-2 text-sm font-medium text-rose-700 dark:text-rose-400">{money ? money(d.consultationFee) : d.consultationFee}</p> : null}
                  <Button asChild size="sm" className="mt-4 w-full">
                    <Link to={`/site/apply?type=doctor-appointment&project=medical&doctorId=${d._id}`}>
                      <CalendarClock className="h-4 w-4" /> Book appointment
                    </Link>
                  </Button>
                </Card>
              </HoverLift>
            ))}
          </div>
        )}
      </Section>
    );
  }

  if (section.type === "text") {
    return (
      <Section title={section.title} subtitle={section.subtitle} centered>
        <div className="w-full max-w-none">
          <Card className="w-full max-w-none p-6 md:p-8 border-l-4 border-emerald-500 bg-white dark:bg-card">
            {section.body && <div className="text-muted-foreground leading-relaxed whitespace-pre-line">{section.body}</div>}
          </Card>
        </div>
      </Section>
    );
  }

  if (section.type === "services") {
    const items = section.items?.length ? section.items : services.map((s) => ({ title: s.title, text: s.description, link: s.link, icon: s.icon }));
    return (
      <Section title={section.title} subtitle={section.subtitle}>
        {section.body && <p className="text-muted-foreground mb-5 max-w-3xl">{section.body}</p>}
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((it, i) => {
            const Icon = PROJECT_ICON[it.icon] || Heart;
            const body = (
              <HoverLift className="h-full">
                <Card className="h-full p-5">
                  <div className="h-11 w-11 rounded-lg bg-primary/10 text-primary flex items-center justify-center mb-3">
                    <Icon className="h-6 w-6" />
                  </div>
                  <h3 className="font-semibold">{it.title}</h3>
                  {it.text && <p className="text-sm text-muted-foreground mt-1">{it.text}</p>}
                  {it.label && <Badge variant="secondary" className="mt-3">{it.label}</Badge>}
                </Card>
              </HoverLift>
            );
            return it.link
              ? (isExternalHref(cmsLink(it.link))
                  ? <a key={i} href={cmsLink(it.link)}>{body}</a>
                  : <Link key={i} to={cmsLink(it.link)}>{body}</Link>)
              : <div key={i}>{body}</div>;
          })}
        </div>
      </Section>
    );
  }

  // Transparency & Annual Reports — a card grid of downloadable reports,
  // audits and policies. Each card carries a title, a badge (label) and copy,
  // with an optional link to the document. The whole card is the link when a
  // link is present; the outline "View / Download" affordance inside is a
  // non-interactive span (never a nested anchor) so the markup stays valid.
  if (section.type === "reports") {
    const items = section.items || [];
    return (
      <Section title={section.title || "Transparency & Annual Reports"} subtitle={section.subtitle}>
        {section.body && <p className="text-muted-foreground mb-5 max-w-3xl">{section.body}</p>}
        {items.length === 0 ? (
          <p className="text-muted-foreground">Annual reports and audit documents will be published here.</p>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((it, i) => {
              const href = it.link ? cmsLink(it.link) : "";
              const external = href && isExternalHref(href);
              const card = (
                <HoverLift className="h-full">
                  <Card className="h-full p-5 flex flex-col">
                    <div className="flex items-start justify-between gap-3">
                      <div className="h-11 w-11 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
                        <FileText className="h-6 w-6" />
                      </div>
                      {it.label && <Badge variant="secondary">{it.label}</Badge>}
                    </div>
                    <h3 className="font-semibold mt-3">{it.title}</h3>
                    {it.text && <p className="text-sm text-muted-foreground mt-1 flex-1">{it.text}</p>}
                    {href && (
                      <Button asChild size="sm" variant="outline" className="mt-4 w-full">
                        <span><Download className="h-4 w-4" /> View / Download</span>
                      </Button>
                    )}
                  </Card>
                </HoverLift>
              );
              return external
                ? <a key={i} href={href} target="_blank" rel="noreferrer">{card}</a>
                : href
                  ? <Link key={i} to={href}>{card}</Link>
                  : <div key={i}>{card}</div>;
            })}
          </div>
        )}
      </Section>
    );
  }

  if (section.type === "stats") {
    const live = [
      { label: "Students", value: stats.students },
      { label: "Trainees", value: stats.trainees },
      { label: "Patients served", value: stats.patients },
      { label: "Branches", value: stats.branches },
    ];
    const items = section.items?.length ? section.items.map((i) => ({ label: i.label || i.title, value: i.value })) : live;
    return (
      <section className="bg-primary text-primary-foreground">
        <div className="mx-auto max-w-7xl px-4 py-14">
          <div className="text-center mb-8">
            <h2 className="text-2xl font-bold">{section.title}</h2>
            {section.subtitle && <p className="opacity-90 mt-1">{section.subtitle}</p>}
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
            {items.map((s, i) => (
              <div key={i} className="text-center">
                <div className="text-3xl md:text-4xl font-extrabold"><CountUp value={s.value} /></div>
                <div className="text-sm opacity-85 mt-1">{s.label}</div>
              </div>
            ))}
          </div>
        </div>
      </section>
    );
  }

  if (section.type === "cta") {
    const buttons = section.items?.length ? section.items : [{ title: "Donate now", link: "/donate" }];
    return (
      <section className="bg-slate-900 text-white">
        <div className="mx-auto max-w-4xl px-4 py-14 text-center">
          <h2 className="text-2xl md:text-3xl font-bold">{section.title}</h2>
          {section.subtitle && <p className="opacity-80 mt-2">{section.subtitle}</p>}
          {section.body && <p className="opacity-70 mt-2 max-w-2xl mx-auto">{section.body}</p>}
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            {buttons.map((b, i) => {
              const href = cmsLink(b.link, "/site/donate");
              return (
                <Button key={i} asChild size="lg" className={i === 0 ? "bg-amber-500 hover:bg-amber-400 text-slate-900" : "bg-emerald-600 hover:bg-emerald-700 text-white"}>
                  {isExternalHref(href) ? <a href={href}>{b.title}</a> : <Link to={href}>{b.title}</Link>}
                </Button>
              );
            })}
          </div>
        </div>
      </section>
    );
  }

  // About GBSKS — history (body), Mission & Vision cards, then a 4-column grid
  // of highlight cards. All content is CMS-authored (Super Admin → Website CMS).
  if (section.type === "about") {
    const items = section.items || [];
    const highlights = [];
    let mission = null;
    let vision = null;
    items.forEach((it) => {
      const tag = String(it.label || it.icon || "").toLowerCase();
      if (/mission/.test(tag)) mission = it;
      else if (/vision/.test(tag)) vision = it;
      else highlights.push(it);
    });
    return (
      <Section title={section.title || "About us"} subtitle={section.subtitle} centered>
        <div className="w-full max-w-none grid lg:grid-cols-3 gap-8">
          <div className="lg:col-span-2 space-y-4">
            {section.body && <div className="text-muted-foreground leading-relaxed whitespace-pre-line">{section.body}</div>}
            {section.image && <img src={section.image} alt="" className="rounded-xl w-full object-cover border" />}
          </div>
          {(mission || vision) && (
            <div className="space-y-4">
              {mission && (
                <Card className="p-5">
                  <div className="h-10 w-10 rounded-lg bg-emerald-600/10 text-emerald-700 dark:text-emerald-400 flex items-center justify-center mb-3"><Target className="h-5 w-5" /></div>
                  <h3 className="font-semibold">{mission.title || "Our Mission"}</h3>
                  {mission.text && <p className="text-sm text-muted-foreground mt-1">{mission.text}</p>}
                </Card>
              )}
              {vision && (
                <Card className="p-5">
                  <div className="h-10 w-10 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center mb-3"><Eye className="h-5 w-5" /></div>
                  <h3 className="font-semibold">{vision.title || "Our Vision"}</h3>
                  {vision.text && <p className="text-sm text-muted-foreground mt-1">{vision.text}</p>}
                </Card>
              )}
            </div>
          )}
        </div>
        {highlights.length > 0 && (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4 mt-10">
            {highlights.map((it, i) => {
              const Icon = PROJECT_ICON[it.icon] || IMPACT_ICON[it.icon] || Heart;
              return (
                <HoverLift key={i} className="h-full">
                  <Card className="p-5 h-full">
                    <div className="h-11 w-11 rounded-lg bg-primary/10 text-primary flex items-center justify-center mb-3"><Icon className="h-6 w-6" /></div>
                    <h3 className="font-semibold">{it.title}</h3>
                    {it.text && <p className="text-sm text-muted-foreground mt-1">{it.text}</p>}
                  </Card>
                </HoverLift>
              );
            })}
          </div>
        )}
      </Section>
    );
  }

  // Chairman & Executive Committee messages — photo, name, designation and the
  // message itself. Each is a CMS item (Super Admin → Website CMS → section
  // type "Chairman / leadership message"). 100% editable, instant on save.
  if (section.type === "leadership") {
    const items = section.items || [];
    return (
      <Section title={section.title || "Message from the Chairman"} subtitle={section.subtitle} centered>
        {section.body && (
          <div className="w-full max-w-none mb-8">
            <Card className="w-full max-w-none p-6 md:p-8 border-l-4 border-emerald-500 bg-white dark:bg-card">
              <div className="text-muted-foreground leading-relaxed whitespace-pre-line">{section.body}</div>
            </Card>
          </div>
        )}
        {items.length > 0 && (
          <div className="w-full max-w-none grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {items.map((m, i) => (
              <HoverLift key={i} className="h-full">
                <Card className="p-6 h-full flex flex-col">
                  <Quote className="h-6 w-6 text-emerald-600/60 mb-3" />
                  <p className="text-sm text-muted-foreground flex-1 whitespace-pre-line italic">{m.text}</p>
                  <div className="mt-5 flex items-center gap-3">
                    {m.image ? (
                      <img src={m.image} alt={m.title} className="h-14 w-14 rounded-full object-cover border" />
                    ) : (
                      <div className="h-14 w-14 rounded-full bg-emerald-600/10 text-emerald-700 dark:text-emerald-400 flex items-center justify-center"><Users className="h-6 w-6" /></div>
                    )}
                    <div className="min-w-0">
                      <div className="font-semibold truncate">{m.title}</div>
                      {m.label && <div className="text-xs text-emerald-700 dark:text-emerald-400 font-medium truncate">{m.label}</div>}
                    </div>
                  </div>
                </Card>
              </HoverLift>
            ))}
          </div>
        )}
      </Section>
    );
  }

  // Photo & Video Gallery — filter tabs (All / Photos / Videos) + a smooth
  // lightbox with framer-motion. Every item is CMS-authored.
  if (section.type === "gallery") {
    const all = (section.items || []).map((it) => ({ ...it, _video: isVideoLink(it.link) }));
    const filtered = galleryFilter === "photos" ? all.filter((i) => !i._video)
      : galleryFilter === "videos" ? all.filter((i) => i._video)
      : all;
    const tabs = [
      { key: "all", label: "All" },
      { key: "photos", label: "Photos" },
      { key: "videos", label: "Videos" },
    ];
    return (
      <Section title={section.title || "Gallery"} subtitle={section.subtitle}>
        {section.body && <p className="text-muted-foreground mb-5 max-w-3xl">{section.body}</p>}
        {all.length === 0 ? (
          <Card className="p-6 text-sm text-muted-foreground">Photos and videos will appear here once added from the CMS.</Card>
        ) : (
          <>
            <div className="flex flex-wrap gap-2 mb-6">
              {tabs.map((tb) => (
                <button
                  key={tb.key}
                  type="button"
                  onClick={() => setGalleryFilter(tb.key)}
                  className={`rounded-full px-4 py-1.5 text-sm font-medium border transition-colors ${galleryFilter === tb.key ? "bg-emerald-600 text-white border-emerald-600" : "bg-background text-muted-foreground hover:text-foreground"}`}
                >
                  {tb.label}
                </button>
              ))}
            </div>
            {filtered.length === 0 ? (
              <Card className="p-6 text-sm text-muted-foreground">No items in this filter yet.</Card>
            ) : (
              <motion.div layout className="grid gap-4 grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                {filtered.map((it, i) => (
                  <motion.button
                    key={`${it.image || it.link || i}-${i}`}
                    type="button"
                    layout
                    onClick={() => setLightbox(it)}
                    whileHover={{ y: -5 }}
                    initial={{ opacity: 0, scale: 0.96 }}
                    whileInView={{ opacity: 1, scale: 1 }}
                    viewport={{ once: true, margin: "-40px" }}
                    transition={{ duration: 0.35 }}
                    className="group relative aspect-video overflow-hidden rounded-xl border bg-muted text-left"
                  >
                    {it.image ? (
                      <img src={it.image} alt={it.title || ""} className="h-full w-full object-cover transition-transform group-hover:scale-105" />
                    ) : (
                      <div className="h-full w-full flex items-center justify-center text-muted-foreground"><Images className="h-8 w-8" /></div>
                    )}
                    {it._video && (
                      <div className="absolute inset-0 flex items-center justify-center bg-black/30 transition group-hover:bg-black/40">
                        <Play className="h-9 w-9 text-white" />
                      </div>
                    )}
                    {it.title && (
                      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent p-2">
                        <span className="text-xs font-medium text-white line-clamp-1">{it.title}</span>
                      </div>
                    )}
                  </motion.button>
                ))}
              </motion.div>
            )}

            {/* Lightbox */}
            <AnimatePresence>
              {lightbox && (
                <motion.div
                  className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={() => setLightbox(null)}
                >
                  <button
                    type="button"
                    aria-label="Close"
                    className="absolute right-4 top-4 inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/25"
                    onClick={() => setLightbox(null)}
                  >
                    <X className="h-5 w-5" />
                  </button>
                  <motion.div
                    className="w-full max-w-4xl"
                    initial={{ opacity: 0, scale: 0.94, y: 16 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.96 }}
                    transition={{ duration: 0.25 }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    {lightbox._video && embedUrl(lightbox.link) ? (
                      <div className="aspect-video w-full overflow-hidden rounded-xl bg-black">
                        <iframe src={embedUrl(lightbox.link)} title={lightbox.title || "Video"} className="h-full w-full" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen />
                      </div>
                    ) : lightbox._video && /\.mp4/i.test(lightbox.link || "") ? (
                      <video src={lightbox.link} controls className="w-full rounded-xl bg-black" />
                    ) : lightbox.image ? (
                      <img src={lightbox.image} alt={lightbox.title || ""} className="w-full rounded-xl object-contain max-h-[80vh]" />
                    ) : (
                      <a href={lightbox.link} target="_blank" rel="noreferrer" className="block text-center text-white underline">Open media</a>
                    )}
                    {lightbox.title && <p className="mt-3 text-center text-sm text-white/90">{lightbox.title}</p>}
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>
          </>
        )}
      </Section>
    );
  }

  // Blog & News — cover, title, date, summary, and a full-article modal.
  if (section.type === "blog") {
    const articles = news || [];
    return (
      <Section title={section.title || "Blog & News"} subtitle={section.subtitle} action={{ to: "/site/news", label: "All news" }}>
        {section.body && <p className="text-muted-foreground mb-5 max-w-3xl">{section.body}</p>}
        {articles.length === 0 ? (
          <Card className="p-6 text-sm text-muted-foreground">Articles will appear here once published from the CMS.</Card>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {articles.slice(0, 6).map((a) => (
              <HoverLift key={a._id} className="h-full">
                <Card className="flex flex-col overflow-hidden p-0 h-full">
                  <button type="button" onClick={() => setOpenArticle(a)} className="text-left">
                    {a.image ? (
                      <img src={a.image} alt={a.title} className="h-44 w-full object-cover" />
                    ) : (
                      <div className="h-44 w-full bg-gradient-to-br from-emerald-600/20 to-slate-900/20 flex items-center justify-center"><Newspaper className="h-10 w-10 text-emerald-700 dark:text-emerald-400" /></div>
                    )}
                    <div className="p-5">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <CalendarDays className="h-3.5 w-3.5" />
                        <span>{fmtDate(a.publishedAt)}</span>
                        {a.category && <Badge variant="secondary" className="capitalize">{a.category}</Badge>}
                      </div>
                      <h3 className="font-semibold mt-2 line-clamp-2">{a.title}</h3>
                      {a.excerpt && <p className="text-sm text-muted-foreground mt-1 line-clamp-3">{a.excerpt}</p>}
                      <span className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-emerald-700 dark:text-emerald-400">Read more <ArrowRight className="h-4 w-4" /></span>
                    </div>
                  </button>
                </Card>
              </HoverLift>
            ))}
          </div>
        )}
        <Modal open={!!openArticle} onClose={() => setOpenArticle(null)} title={openArticle?.title} size="xl">
          {openArticle?.image && <img src={openArticle.image} alt={openArticle.title} className="w-full rounded-lg mb-4 object-cover max-h-80" />}
          <div className="text-xs text-muted-foreground mb-3">{fmtDate(openArticle?.publishedAt)}</div>
          <div className="text-sm leading-relaxed whitespace-pre-line text-foreground">{openArticle?.body || openArticle?.excerpt}</div>
        </Modal>
      </Section>
    );
  }

  // Top Donors & Testimonials ("Our Best Donors") — featured donors with avatar,
  // contribution highlight (label) and their quote/message.
  if (section.type === "testimonials" || section.type === "topDonors" || section.type === "donors") {
    const items = section.items?.length ? section.items : [];
    return (
      <Section title={section.title || "Our Best Donors"} subtitle={section.subtitle}>
        {section.body && <p className="text-muted-foreground mb-5 max-w-3xl">{section.body}</p>}
        {items.length === 0 ? (
          <Card className="p-6 text-sm text-muted-foreground">Featured donors will appear here once added from the CMS.</Card>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((d, i) => (
              <HoverLift key={i} className="h-full">
                <Card className="p-6 flex flex-col h-full">
                  <div className="flex items-center gap-3">
                    {d.image ? (
                      <img src={d.image} alt={d.title} className="h-14 w-14 rounded-full object-cover" />
                    ) : (
                      <div className="h-14 w-14 rounded-full bg-emerald-600/10 text-emerald-700 dark:text-emerald-400 flex items-center justify-center"><Heart className="h-6 w-6" /></div>
                    )}
                    <div className="min-w-0">
                      <div className="font-semibold truncate">{d.title}</div>
                      {d.label && <div className="text-xs text-emerald-700 dark:text-emerald-400 font-medium truncate">{d.label}</div>}
                    </div>
                  </div>
                  {d.text && <p className="text-sm text-muted-foreground mt-4 flex-1 italic">“{d.text}”</p>}
                </Card>
              </HoverLift>
            ))}
          </div>
        )}
      </Section>
    );
  }

  // Contact Us & WhatsApp — 2-column: form (left) + org details & WhatsApp (right).
  if (section.type === "contact") {
    const wa = String(org.whatsapp || org.hotline || org.phone || "").replace(/[^\d]/g, "");
    return (
      <Section title={section.title || "Contact Us"} subtitle={section.subtitle}>
        <div className="grid lg:grid-cols-2 gap-8">
          <Card className="p-6">
            {contactDone ? (
              <div className="text-center py-10">
                <div className="h-14 w-14 rounded-full bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-400 flex items-center justify-center mx-auto mb-4"><CheckCircle2 className="h-7 w-7" /></div>
                <h3 className="text-lg font-semibold">Message received</h3>
                <p className="text-muted-foreground mt-1">Thank you for reaching out. Our team will get back to you soon.</p>
                <Button variant="outline" className="mt-5" onClick={() => setContactDone(false)}>Send another message</Button>
              </div>
            ) : (
              <form onSubmit={sendContact} className="space-y-4">
                <FormField label="Name" required><Input value={contact.name} onChange={(e) => setContact({ ...contact, name: e.target.value })} placeholder="Your name" /></FormField>
                <div className="grid sm:grid-cols-2 gap-4">
                  <FormField label="Phone Number"><Input value={contact.phone} onChange={(e) => setContact({ ...contact, phone: e.target.value })} placeholder="01XXXXXXXXX" /></FormField>
                  <FormField label="Email (optional)"><Input type="email" value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} placeholder="you@example.com" /></FormField>
                </div>
                <FormField label="Message" required><Textarea rows={5} value={contact.message} onChange={(e) => setContact({ ...contact, message: e.target.value })} placeholder="Write your message…" /></FormField>
                <Button type="submit" disabled={contactSaving} className="bg-emerald-600 text-white hover:bg-emerald-700">
                  <Send className="h-4 w-4" /> {contactSaving ? "Sending…" : "Send Message"}
                </Button>
              </form>
            )}
          </Card>
          <Card className="p-6">
            <h3 className="font-semibold mb-4">{org.name || "Head Office"}</h3>
            <ul className="space-y-3 text-sm text-muted-foreground">
              {org.address && <li className="flex items-start gap-2"><MapPin className="h-4 w-4 mt-0.5 shrink-0" /> <span>{org.address}</span></li>}
              {org.email && <li className="flex items-center gap-2"><Mail className="h-4 w-4 shrink-0" /> <span>{org.email}</span></li>}
              {org.phone && <li className="flex items-center gap-2"><Phone className="h-4 w-4 shrink-0" /> <span>{org.phone}</span></li>}
              {(org.hotline || org.whatsapp) && <li className="flex items-center gap-2"><Phone className="h-4 w-4 shrink-0" /> <span>Hotline: {org.hotline || org.whatsapp}</span></li>}
            </ul>
            {wa && (
              <a
                href={`https://wa.me/${wa}`}
                target="_blank"
                rel="noreferrer"
                className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-md bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                <MessageCircle className="h-4 w-4" /> Chat on WhatsApp
              </a>
            )}
          </Card>
        </div>
      </Section>
    );
  }

  // Frequently Asked Questions — a clean, interactive accordion. The CMS
  // section supplies the title/subtitle plus one item per Q&A (item.title =
  // question, item.text = answer). Every saved question & answer renders here.
  if (section.type === "faq") {
    const items = (section.items || []).filter((it) => it && (it.title || it.text));
    return (
      <Section title={section.title || "Frequently Asked Questions"} subtitle={section.subtitle} centered>
        {section.body && <p className="text-muted-foreground mb-6 w-full max-w-none text-center">{section.body}</p>}
        {items.length > 0 && (
          <div className="w-full max-w-none divide-y divide-border rounded-xl border bg-card shadow-sm">
            {items.map((it, i) => {
              const isOpen = faqOpen === i;
              return (
                <div key={it._id || i}>
                  <button
                    type="button"
                    onClick={() => setFaqOpen(isOpen ? null : i)}
                    aria-expanded={isOpen}
                    className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left"
                  >
                    <span className="font-medium">{it.title}</span>
                    <ChevronRight className={`h-5 w-5 shrink-0 text-emerald-600 transition-transform duration-200 ${isOpen ? "rotate-90" : ""}`} />
                  </button>
                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.25, ease: "easeOut" }}
                        className="overflow-hidden"
                      >
                        <div className="px-5 pb-4 text-sm text-muted-foreground leading-relaxed whitespace-pre-line">{it.text}</div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        )}
      </Section>
    );
  }

  // Unknown / extensible block types fall back to a simple text render so new
  // CMS types never break the page.
  if (!section.title && !section.body) return null;
  return (
    <Section title={section.title} subtitle={section.subtitle} centered>
      {section.body && (
        <div className="w-full max-w-none">
          <Card className="w-full max-w-none p-6 md:p-8">
            <div className="text-muted-foreground leading-relaxed whitespace-pre-line">{section.body}</div>
          </Card>
        </div>
      )}
    </Section>
  );
}
