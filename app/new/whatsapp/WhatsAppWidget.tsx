"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { recordClock, recordingMime, transcodeToMp3 } from "@/app/lib/voice-note";
import { colourForLabel, inkOnLabel } from "@/app/lib/labels/colours";
import { ConvertToMember } from "./ConvertToMember";
import { NewContact } from "./NewContact";
import { ago, dialRegion, hueOf, initials, preview } from "../format";

type Thread = {
  memberId: number;
  name: string;
  phone: string;
  unread: number;
  lastAt: string;
  lastBody: string;
  lastType: string;
  lastFilename: string;
  lastDirection: "incoming" | "outgoing";
  windowOpen: boolean;
  /** She has written from Afkar's app — the row and her messages carry «آب». */
  hasApp?: boolean;
  replyChannel?: "whatsapp" | "app";
  labels: Array<{ id: number; name: string; colour: string }>;
};

type Message = {
  id: number;
  direction: "incoming" | "outgoing";
  body: string;
  status: string;
  createdAt: string;
  messageType?: string;
  mediaUrl?: string | null;
  mediaMimeType?: string | null;
  mediaFilename?: string | null;
  channel?: "whatsapp" | "app";
};

type Template = {
  name: string;
  language: string;
  status: string;
  bodyText: string;
  paramCount: number;
  /**
   * أرقام أزرار الرابط المتغيّرة (غير زر الهسرة). قالب فيه واحد منهن
   * **ما بينبعت بلا قيمة** — ميتا بترفض الرسالة كلها.
   */
  urlButtonIndexes?: number[];
};

type CleanPath = { groupId: number; name: string; startDate: string; formToken: string | null };

/**
 * Dragging the edge of a pane, the way a column is widened in Excel.
 *
 * Three regions share the row — the dashboard, the open conversation, and
 * the rail of threads — and which one needs the room changes with the
 * hour: reading a long reply is not the same work as scanning the list.
 * The proportions Wisam set are the starting point, not a verdict.
 *
 * Widths are kept as percentages, not pixels, so a resized window keeps
 * the proportion rather than the number, and they are remembered in this
 * browser. Double-click a grip to put it back where it started.
 */
const GRIPS = {
  /** The boundary between WhatsApp and the dashboard, while a chat is open. */
  pane: { key: "afkar:wa:pane", fallback: 40, min: 20, max: 72, prop: "--wa-pane" },
  /** The same boundary with no chat open: the rail alone is narrower. */
  paneClosed: { key: "afkar:wa:paneClosed", fallback: 22, min: 12, max: 60, prop: "--wa-pane-closed" },
  /** Inside the pane: the rail against the conversation. */
  rail: { key: "afkar:wa:rail", fallback: 37.5, min: 18, max: 78, prop: "--wa-rail" }
} as const;

type GripName = keyof typeof GRIPS;

/** طيّ اللوحة بينتذكر بهاد المتصفح، زي عرض الأعمدة. */
const FOLD_KEY = "afkar:wa:folded";

function readWidth(name: GripName) {
  const grip = GRIPS[name];
  const live = parseFloat(
    document.querySelector<HTMLElement>(".crmWork")?.style.getPropertyValue(grip.prop) ?? ""
  );
  if (live >= grip.min && live <= grip.max) {
    return live;
  }
  try {
    const stored = Number(localStorage.getItem(grip.key));
    if (stored >= grip.min && stored <= grip.max) {
      return stored;
    }
  } catch {
    // Storage blocked: the defaults are perfectly usable.
  }
  return grip.fallback;
}

function applyWidth(name: GripName, percent: number) {
  const grip = GRIPS[name];
  const clamped = Math.min(grip.max, Math.max(grip.min, percent));
  document.querySelector<HTMLElement>(".crmWork")?.style.setProperty(grip.prop, `${clamped}%`);
  try {
    localStorage.setItem(grip.key, String(Math.round(clamped * 10) / 10));
  } catch {
    // Not being able to remember it is not a reason to refuse the drag.
  }
  return clamped;
}

function PaneGrip({ name, label }: { name: GripName; label: string }) {
  function drag(event: React.PointerEvent<HTMLDivElement>) {
    const handle = event.currentTarget;
    // The pane sits flush against the right edge in RTL, so a width is
    // measured from that edge inwards — and the rail from the pane's own
    // right edge, not the screen's.
    const edge =
      name === "rail"
        ? handle.closest<HTMLElement>(".waPane")?.getBoundingClientRect()
        : document.querySelector<HTMLElement>(".crmWork")?.getBoundingClientRect();
    if (!edge || edge.width <= 0) {
      return;
    }

    handle.setPointerCapture(event.pointerId);
    document.body.classList.add("isResizing");

    const move = (moved: PointerEvent) => {
      applyWidth(name, ((edge.right - moved.clientX) / edge.width) * 100);
    };
    const done = () => {
      document.body.classList.remove("isResizing");
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", done);
      window.removeEventListener("pointercancel", done);
    };

    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", done);
    window.addEventListener("pointercancel", done);
  }

  return (
    <div
      aria-label={label}
      aria-orientation="vertical"
      className="waGrip"
      onDoubleClick={() => applyWidth(name, GRIPS[name].fallback)}
      onKeyDown={(event) => {
        // The keyboard moves it too: a pointer is not the only way to
        // say «this needs more room».
        const step = event.key === "ArrowLeft" ? 2 : event.key === "ArrowRight" ? -2 : 0;
        if (!step) {
          return;
        }
        event.preventDefault();
        applyWidth(name, readWidth(name) + step);
      }}
      onPointerDown={drag}
      role="separator"
      tabIndex={0}
    />
  );
}

/**
 * What a message actually is, rather than the id of the file behind it.
 *
 * Without this a voice note read as «wamid.HBgMOTcy…jpg» — the raw
 * identifier, in the bubble, where the message should have been.
 */
function MessageBody({ message }: { message: Message }) {
  const kind = message.messageType ?? "text";
  const mime = message.mediaMimeType ?? "";

  if (message.mediaUrl && (kind === "image" || mime.startsWith("image/"))) {
    return (
      <>
        <img alt={message.mediaFilename ?? ""} className="waMedia" src={message.mediaUrl} />
        {message.body ? <p dir="auto">{message.body}</p> : null}
      </>
    );
  }

  if (message.mediaUrl && (kind === "video" || mime.startsWith("video/"))) {
    return (
      <>
        <video className="waMedia" controls playsInline preload="metadata" src={message.mediaUrl} />
        {message.body ? <p dir="auto">{message.body}</p> : null}
      </>
    );
  }

  if (message.mediaUrl && (kind === "audio" || mime.startsWith("audio/"))) {
    return <audio className="waAudio" controls preload="metadata" src={message.mediaUrl} />;
  }

  if (message.mediaUrl) {
    return (
      <a className="waFile" href={message.mediaUrl} rel="noreferrer" target="_blank">
        📎 {message.mediaFilename || message.body || "افتحي الملف"}
      </a>
    );
  }

  return <p dir="auto" style={{ margin: 0, whiteSpace: "pre-wrap" }}>{message.body}</p>;
}

/**
 * WhatsApp beside the work rather than instead of it.
 *
 * The old inbox was the whole screen, so it could load every member and
 * give the conversation all the room there was. Here it is a column: a
 * narrow rail of threads and search, and one conversation open next to it.
 * It is a new component rather than the old page squeezed — a 2,400-line
 * screen built for full width does not become a sidebar by resizing.
 */
/**
 * وصلت ولا لأ.
 *
 * 🔴 كانت بالإنبوكس القديم وبس. بالنيو كل رسالة بتبيّن زي ما انبعتت
 * بنجاح — بينما `status` محفوظة بكل صفّ وجايّة من ويبهوك ميتا. يعني
 * رسالة فشلت وما حدا لاحظ: نفس المنظر بالضبط.
 *
 * 🔑 **«مقبولة» مش «وصلت».** ميتا بتقبل الرسالة أولاً وبترجّع `wamid`،
 * والتسليم بيجي بويبهوك بعدين — وبرا نافذة الـ24 ساعة النص الحر
 * بينقبَل وبينرمى بلا أي خطأ. فالشيكة الوحيدة معناها «ميتا خدتها»،
 * والشيكتين «وصلت لتلفونها». الفرق بينهن هو كل الفرق.
 */
function StatusTicks({ status }: { status: string }) {
  if (status === "pending") {
    return <span className="waTicks" title="عم تنبعت">⏳</span>;
  }
  if (status === "failed") {
    return <span className="waTicks failed" title="فشلت">⚠</span>;
  }
  if (status === "accepted" || status === "sent") {
    return <span className="waTicks" title={status === "sent" ? "انبعتت" : "ميتا خدتها — لسّه ما وصلت"}>✓</span>;
  }
  if (status === "delivered") {
    return <span className="waTicks" title="وصلت">✓✓</span>;
  }
  if (status === "read") {
    return <span className="waTicks read" title="انقرأت">✓✓</span>;
  }
  return null;
}

export function WhatsAppWidget({
  canDelete,
  canEdit,
  canSend
}: {
  canDelete: boolean;
  canEdit: boolean;
  canSend: boolean;
}) {
  const [threads, setThreads] = useState<Thread[]>([]);
  const [unreadTotal, setUnreadTotal] = useState(0);
  const [query, setQuery] = useState("");
  /**
   * اللوحة مطوية ولا لأ — بينتذكر بهاد المتصفح.
   *
   * ⚠️ بينقرا بعد التركيب مش وقت أول رسم: السيرفر ما بيعرف تخزين
   * المتصفح، ولو رسمنا المطوية من أول لحظة بتختلف نسخة السيرفر عن
   * نسخة المتصفح وبترمي React الشجرة كلها.
   */
  const [collapsed, setCollapsed] = useState(false);
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
    try {
      setCollapsed(window.localStorage.getItem(FOLD_KEY) === "yes");
    } catch {
      // متصفح بوضع خاص بيرمي على التخزين. اللوحة بتفتح، وهاد الصح.
    }
  }, []);
  useEffect(() => {
    if (!mounted) {
      return;
    }
    try {
      window.localStorage.setItem(FOLD_KEY, collapsed ? "yes" : "no");
    } catch {
      // مش مشكلة: بتضل مفتوحة بالجلسة الجاية وبس.
    }
  }, [collapsed, mounted]);
  const [openId, setOpenId] = useState<number | null>(null);
  // The rail is filtered by the search box. Without a copy of the thread,
  // typing a name would close the conversation that is open.
  const [openThread, setOpenThread] = useState<Thread | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [limit, setLimit] = useState(40);
  // الحذف بدّه الرقم ينكتب بالإيد. القائمة بتتفلتر وبتتحرّك، والزرّ لحاله
  // على المحادثة المفتوحة مش حاجز كافي للي ما بينرجع عنه.
  const [converting, setConverting] = useState(false);
  const [erasing, setErasing] = useState(false);
  const [erasePhone, setErasePhone] = useState("");
  const [eraseBusy, setEraseBusy] = useState(false);
  const [eraseError, setEraseError] = useState("");

  // الرسالة الصوتية. المسجّل والمقاطع بـref مش بـstate: ما بينرسموا،
  // و`onstop` بيقرا منهن بعد ما تنتهي الدورة اللي أوقفته.
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const cancelledRef = useRef(false);
  const tickRef = useRef<number | null>(null);

  // The remembered widths, put back before the first paint of the pane.
  useEffect(() => {
    for (const name of ["pane", "paneClosed", "rail"] as const) {
      applyWidth(name, readWidth(name));
    }
  }, []);
  const [file, setFile] = useState<File | null>(null);
  const [templates, setTemplates] = useState<Template[]>([]);
  /** القالب اللي مستني قيمة لزر رابطه — وما بينبعت قبلها. */
  const [needsLink, setNeedsLink] = useState<Template | null>(null);
  const [cleanPaths, setCleanPaths] = useState<CleanPath[]>([]);
  const [picking, setPicking] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);

  const open = threads.find((thread) => thread.memberId === openId) ?? openThread;

  // الرد بيروح بنفس القناة اللي إجت منها آخر رسالة — وبتتبدّل بكبسة.
  const [channel, setChannel] = useState<"whatsapp" | "app">("whatsapp");
  useEffect(() => {
    setChannel(open?.replyChannel ?? "whatsapp");
  }, [openId, open?.replyChannel]);
  // التطبيق ما إله نافذة ٢٤ ساعة: الرد هناك دايماً مسموح.
  const canWrite = channel === "app" || Boolean(open?.windowOpen);

  const loadThreads = useCallback(async () => {
    const response = await fetch(`/api/inbox/threads?q=${encodeURIComponent(query)}&limit=${limit}`);
    if (!response.ok) {
      return;
    }
    const payload = (await response.json()) as { threads: Thread[]; unreadTotal: number; hasMore?: boolean };
    setThreads(payload.threads);
    setUnreadTotal(payload.unreadTotal);
    setHasMore(Boolean(payload.hasMore));
  }, [query, limit]);

  const loadMessages = useCallback(async (memberId: number) => {
    const response = await fetch(`/api/members/${memberId}/messages`);
    if (!response.ok) {
      return;
    }
    const payload = (await response.json()) as { messages: Message[] };
    setMessages(payload.messages ?? []);
  }, []);

  // The rail refreshes on its own; a reply that lands while Afkar is in the
  // CRM should show up without her going looking for it.
  useEffect(() => {
    void loadThreads();
    const timer = setInterval(() => void loadThreads(), 30_000);
    return () => clearInterval(timer);
  }, [loadThreads]);

  useEffect(() => {
    if (openId === null) {
      setMessages([]);
      return;
    }
    void loadMessages(openId);
    void fetch(`/api/members/${openId}/read`, { method: "POST" }).then(() => loadThreads());
    const timer = setInterval(() => void loadMessages(openId), 20_000);
    return () => clearInterval(timer);
  }, [openId, loadMessages, loadThreads]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  /**
   * «Treat this as if we never opened it.»
   *
   * Opening a thread marks it read on the spot, and until now there was no
   * way back: a conversation you glanced at while busy was gone from the
   * unread list for good. This puts it back where it was — no flag of its
   * own, just the read mark moved behind her last message — and closes the
   * panel, because leaving it open is exactly the «we opened it» this
   * undoes.
   */
  async function markUnread() {
    if (!openId) {
      return;
    }
    const response = await fetch(`/api/members/${openId}/unread`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}"
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      setError(payload.error ?? "ما قدرنا نعلّمها كغير مقروءة.");
      return;
    }
    setOpenId(null);
    setOpenThread(null);
    await loadThreads();
  }

  /**
   * A file goes up as raw bytes with its own type, not as a form field:
   * the route reads the body as the file and takes the name and caption
   * from the query, which is what keeps a 60 MB video off the heap.
   */
  async function sendFile() {
    if (!openId || !file) {
      return;
    }
    setSending(true);
    setError("");
    const mimeType = file.type.split(";")[0].trim() || "application/octet-stream";
    const query = new URLSearchParams({
      memberId: String(openId),
      caption: draft,
      filename: file.name,
      mimeType,
      ...(channel === "app" ? { channel: "app" } : {})
    });
    const response = await fetch(`/api/messages/send-media?${query}`, {
      method: "POST",
      headers: { "Content-Type": mimeType },
      body: file
    });
    const payload = await response.json().catch(() => ({}));
    setSending(false);
    if (!response.ok) {
      setError(payload.error ?? "ما زبط إرسال الملف.");
      return;
    }
    setFile(null);
    setDraft("");
    await loadMessages(openId);
    await loadThreads();
  }

  /**
   * تسجيل رسالة صوتية.
   *
   * 🔑 **المقاطع بـref مش بـstate.** `onstop` بينفّذ بعد ما تخلص
   * الدورة اللي كبست فيها «وقّفي» — فلو كانت المقاطع بـstate كان
   * بيقرا لقطة قديمة وبيطلّع ملف ناقص أو فاضي.
   *
   * وبينحوّل لـMP3 قبل الإرسال: واتساب بيرفض حاويات المتصفّح،
   * والتفصيل بـ`voice-note.ts`.
   */
  async function startRecording() {
    const mime = recordingMime();
    if (mime === null) {
      setError("هاد المتصفّح ما بيسجّل صوت — أرفقي ملف صوتي بدلها.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      chunksRef.current = [];
      cancelledRef.current = false;

      recorder.ondataavailable = (event) => {
        if (event.data.size) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        // ⚠️ المايك لازم ينسكّر بأي حال — وإلا بيضل مؤشّر التسجيل
        // شغّال بالمتصفّح بعد ما تخلص الرسالة.
        stream.getTracks().forEach((track) => track.stop());
        setRecording(false);
        if (tickRef.current) {
          window.clearInterval(tickRef.current);
          tickRef.current = null;
        }
        if (cancelledRef.current) {
          return;
        }
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        void (async () => {
          try {
            // بتنحطّ كملف جاهز، فبتمرق من نفس مسار الإرسال تبع المرفقات
            // — وبتقدري تسمعيها وتشيليها قبل ما تبعتيها.
            setFile(await transcodeToMp3(blob));
          } catch {
            setError("ما قدرنا نجهّز التسجيل — جرّبي كمان مرة.");
          }
        })();
      };

      recorderRef.current = recorder;
      recorder.start();
      setRecordSeconds(0);
      setRecording(true);
      tickRef.current = window.setInterval(() => setRecordSeconds((seconds) => seconds + 1), 1000);
    } catch {
      setError("المايك محجوب — اسمحي إله بالمتصفّح وجرّبي كمان مرة.");
    }
  }

  function stopRecording(cancel: boolean) {
    cancelledRef.current = cancel;
    recorderRef.current?.stop();
  }

  // الودجت بتنسكّر وهي بتسجّل: المايك لازم ينسكّر معها.
  useEffect(
    () => () => {
      recorderRef.current?.stream?.getTracks().forEach((track) => track.stop());
      if (tickRef.current) {
        window.clearInterval(tickRef.current);
      }
    },
    []
  );

  /**
   * Outside the 24-hour window only an approved template reaches her —
   * free text is accepted by Meta and then dropped, with no error.
   */
  async function sendTemplate(template: Template, urlButtonParams: string[] = []) {
    if (!openId) {
      return;
    }

    // 🔑 الوقفة قبل الإرسال، مش بعد ما ترفض ميتا. القالب اللي فيه زر
    // رابط متغيّر بدّه قيمة، وبلاها الرد بيرجع «بارامتر ناقص» وما
    // بيذكر الأزرار — فاللي بيقرا الخطأ بيدوّر ببارامترات النص.
    const needed = template.urlButtonIndexes?.length ?? 0;
    if (needed && urlButtonParams.length !== needed) {
      setNeedsLink(template);
      await loadCleanPaths();
      return;
    }
    setSending(true);
    setError("");
    const response = await fetch("/api/messages/send-template", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        memberId: openId,
        templateName: template.name,
        templateLanguage: template.language,
        bodyParams: Array.from({ length: template.paramCount }, (_, at) => (at === 0 ? "{{name}}" : "")),
        bodyPreview: template.bodyText,
        urlButtonParams
      })
    });
    const payload = await response.json().catch(() => ({}));
    setSending(false);
    setPicking(false);
    setNeedsLink(null);
    if (!response.ok) {
      setError(payload.error ?? "ما زبط إرسال القالب.");
      return;
    }
    await loadMessages(openId);
    await loadThreads();
  }

  async function loadCleanPaths() {
    if (cleanPaths.length) {
      return;
    }
    const response = await fetch("/api/paths/clean");
    if (!response.ok) {
      return;
    }
    const payload = (await response.json().catch(() => ({}))) as {
      paths?: Array<{ groupId: number; name: string; startDate: string; formToken: string | null }>;
    };
    setCleanPaths(payload.paths ?? []);
  }

  async function openTemplates() {
    setPicking(true);
    if (templates.length) {
      return;
    }
    const response = await fetch("/api/templates");
    if (response.ok) {
      const payload = await response.json();
      setTemplates((payload.templates ?? []).filter((item: Template) => item.status === "APPROVED"));
    }
  }

  async function send() {
    if (!openId || !draft.trim()) {
      return;
    }

    setSending(true);
    setError("");

    const response = await fetch("/api/messages/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memberId: openId, text: draft, channel })
    });
    const payload = await response.json().catch(() => ({}));
    setSending(false);

    if (!response.ok) {
      setError(payload.error ?? "فشل الإرسال.");
      return;
    }

    setDraft("");
    await loadMessages(openId);
    await loadThreads();
  }

  async function erase() {
    if (!open) {
      return;
    }
    setEraseBusy(true);
    setEraseError("");

    const response = await fetch(
      `/api/members/${open.memberId}?phone=${encodeURIComponent(erasePhone.trim())}`,
      { method: "DELETE" }
    );
    const payload = await response.json().catch(() => ({}));
    setEraseBusy(false);

    if (!response.ok) {
      setEraseError(payload.error ?? "ما زبط الحذف.");
      return;
    }

    setErasing(false);
    setErasePhone("");
    setOpenId(null);
    setOpenThread(null);
    await loadThreads();
  }

  // 🔑 **اللوحة بتنطوي.** على لابتوب صغير بتاخد ربع الشاشة، والجدول
  // اللي جنبها فيه عشرين عمود — فالشغل على الجدول بيصير بشق النفس.
  // المطوية بتسيب شريط ضيّق فيه الاسم وعدّاد اللي ما انقرا، فالقرار
  // «أفتحها ولا لأ» بيضل قدّام العين بدل ما تختفي اللوحة بلا رجعة.
  if (mounted && collapsed) {
    return (
      <aside className="waPane" data-collapsed="yes">
        <button className="waReopen" onClick={() => setCollapsed(false)} title="افتح الواتساب" type="button">
          <span className="waReopenText">واتساب</span>
          {unreadTotal > 0 && <span className="crmPill alert">{unreadTotal}</span>}
        </button>
      </aside>
    );
  }

  return (
    /* The conversation is not drawn until one is chosen, and the rail
       alone leaves the system 85% of the screen instead of 60%. */
    <aside className="waPane" data-open={open ? "yes" : "no"}>
      {/* The edge against the dashboard. Which of the two boundaries it
          moves depends on whether a conversation is open, because the two
          states are deliberately different widths. */}
      <PaneGrip label="عرض الواتساب" name={open ? "pane" : "paneClosed"} />

      {/* The rail: search, threads, and the way out to the old screen. */}
      <div className="waRail">
        {open ? <PaneGrip label="عرض قائمة المحادثات" name="rail" /> : null}
        <div className="waRailHead">
          <button
            className="waFold"
            onClick={() => setCollapsed(true)}
            title="اطوِ لوحة الواتساب — بتفضى الشاشة للجدول"
            type="button"
          >
            ⟨
          </button>
          <span className="waTitle">واتساب</span>
          {unreadTotal > 0 && <span className="crmPill alert">{unreadTotal}</span>}
          {/* جهة اتصال جديدة بتنفتح محادثتها على طول — القائمة ما
              بتعرض مين بلا رسالة، فاستنيانها بيخفي اللي انضاف. */}
          <NewContact
            onOpen={(member) => {
              setOpenId(member.id);
              setOpenThread({
                memberId: member.id,
                name: member.name,
                phone: member.phone,
                unread: 0,
                lastAt: "",
                lastBody: "",
                lastType: "text",
                lastFilename: "",
                lastDirection: "outgoing",
                // بلا رسالة داخلة = بلا نافذة ٢٤ ساعة. القالب هو
                // الطريق الوحيد، والشاشة بتعرضه لحالها على هالحالة.
                windowOpen: false,
                labels: []
              });
              void loadThreads();
            }}
          />
        </div>

        <input
          className="waSearch"
          onChange={(event) => {
            setQuery(event.target.value);
            setLimit(40);
          }}
          placeholder="بحث"
          type="search"
          value={query}
        />

        <div className="waThreads">
          {threads.length === 0 ? (
            <p className="crmEmpty" style={{ padding: "18px 10px", fontSize: 13 }}>
              لا محادثات.
            </p>
          ) : (
            threads.map((thread) => (
              <button
                className={thread.memberId === openId ? "waThread current" : "waThread"}
                key={thread.memberId}
                onClick={() => {
                  setOpenId(thread.memberId);
                  setOpenThread(thread);
                }}
                type="button"
              >
                <span className="crmAvatar" data-hue={hueOf(thread.name || thread.phone)}>
                  {initials(thread.name || thread.phone)}
                </span>
                <span className="waThreadText">
                  <span className="waThreadName">
                    {thread.name.trim() || thread.phone}
                    {thread.unread > 0 && <span className="waDot">{thread.unread}</span>}
                  </span>
                  <span className="waThreadLast">
                    {thread.lastDirection === "outgoing" ? "↩ " : ""}
                    {preview({ type: thread.lastType, body: thread.lastBody, filename: thread.lastFilename }).slice(0, 40) || "—"}
                  </span>
                  {/*
                    The lists she is on, on her own row: the دفعة, the
                    مسار, the حالة. Nothing at all when she is on none —
                    an empty row says «no label» more clearly than a
                    placeholder that has to be read first.
                  */}
                  {/* حرفَي الدولة بيقعدوا بنفس الصف مع الملصقات، لأنهن
                      بينقروا بنفس الطريقة: «من أي قائمة» و«من وين». */}
                  {thread.labels.length || dialRegion(thread.phone) || thread.hasApp ? (
                    <span className="waThreadLabels">
                      {thread.hasApp ? (
                        <span className="labelChip tiny waApp" title="كتبتلنا من تطبيق أفكار">
                          آب
                        </span>
                      ) : null}
                      {(() => {
                        const region = dialRegion(thread.phone);
                        return region ? (
                          <span
                            className={region.known ? "labelChip tiny waRegion" : "labelChip tiny waRegion odd"}
                            title={region.known ? thread.phone : `مفتاح غير متوقّع: ${thread.phone}`}
                          >
                            {region.code}
                          </span>
                        ) : null;
                      })()}
                      {thread.labels.map((label) => {
                        const background = colourForLabel(label);
                        return (
                          <span
                            className="labelChip tiny"
                            key={label.id}
                            style={{ background, color: inkOnLabel(background) }}
                          >
                            {label.name}
                          </span>
                        );
                      })}
                    </span>
                  ) : null}
                  <span className="waThreadWhen">{ago(thread.lastAt)}</span>
                </span>
              </button>
            ))
          )}
        </div>

        {/*
          The rail holds the newest forty; the rest are a press away. A
          button rather than an endless scroll: the list is something you
          work down, and knowing where the end is matters.
        */}
        {hasMore ? (
          <button className="waMore" onClick={() => setLimit((current) => current + 40)} type="button">
            حمّلي محادثات أكثر
          </button>
        ) : null}

        {/* كان بيأشّر على الإنبوكس القديم. المحادثة الكاملة بالنيو
            محلّها ملف الشخص. */}
        <a className="waOld" href="/new/people">
          كل المنتسبين
        </a>
      </div>

      {converting && open && (
        <ConvertToMember
          memberId={open.memberId}
          onClose={() => setConverting(false)}
          onDone={loadThreads}
        />
      )}

      {/* The conversation, only once there is one. */}
      {open && (
        <div className="waChat">
          <header className="waChatHead">
            <Link className="waChatName" href={`/new/people/${open.memberId}`}>
              {open.name}
            </Link>
            {channel === "app" ? (
              <span className="crmPill live">الرد بالتطبيق</span>
            ) : (
              <span className={open.windowOpen ? "crmPill live" : "crmPill open"}>
                {open.windowOpen ? "النافذة مفتوحة" : "النافذة مغلقة"}
              </span>
            )}
            {open.hasApp ? (
              <span className="waChannel" role="group" aria-label="وين بيروح الرد">
                <button
                  aria-pressed={channel === "whatsapp"}
                  className={channel === "whatsapp" ? "crmBtn primary" : "crmBtn"}
                  onClick={() => setChannel("whatsapp")}
                  type="button"
                >
                  واتساب
                </button>
                <button
                  aria-pressed={channel === "app"}
                  className={channel === "app" ? "crmBtn primary" : "crmBtn"}
                  onClick={() => setChannel("app")}
                  type="button"
                >
                  آب
                </button>
              </span>
            ) : null}
            <button
              className="waUnread"
              onClick={() => void markUnread()}
              title="بترجع المحادثة لغير المقروءة، كأننا ما فتحناها"
              type="button"
            >
              علّمها كغير مقروءة
            </button>
            {canEdit && (
              <button
                className="waConvert"
                onClick={() => setConverting(true)}
                title="تسجيل أوّلي: الاسم ← الدفع ← المنتَج"
                type="button"
              >
                تحويل لمنتسب
              </button>
            )}
            {canDelete && (
              <button
                className="waErase"
                onClick={() => {
                  setErasing(true);
                  setErasePhone("");
                  setEraseError("");
                }}
                title="حذف المنتسب ومعه كل محادثته"
                type="button"
              >
                حذف
              </button>
            )}
            <button
              aria-label="إغلاق المحادثة"
              className="waClose"
              onClick={() => {
                setOpenId(null);
                setOpenThread(null);
              }}
              title="إغلاق المحادثة"
              type="button"
            >
              ×
            </button>
          </header>

          {erasing && (
            /* ما في «تراجع». الرقم بينكتب بالإيد لأنه هو الإشي الوحيد
               اللي بيثبت إنك قاصدة هاي المحادثة بالذات — الاسم بينتكرر
               والصف بيتحرّك لما توصل رسالة. */
            <div className="waErasePanel">
              <p className="waEraseWho">
                بينمحي <strong>{open.name || "بلا اسم"}</strong> ومعه كل رسائله وملفاته.
                <span className="waEraseKeep">
                  الاستمارة اللي عبّاها والدفعات بتضل — بس بتفكّ عنه.
                </span>
              </p>
              <p className="waEraseWarn">ما في رجعة عن هاي.</p>
              <label className="waEraseField">
                <span>
                  اكتبي رقمه للتأكيد: <code className="crmLtr">{open.phone}</code>
                </span>
                <input
                  autoFocus
                  className="crmLtr"
                  onChange={(event) => setErasePhone(event.target.value)}
                  placeholder={open.phone}
                  value={erasePhone}
                />
              </label>
              {eraseError ? <p className="crmError">{eraseError}</p> : null}
              <div className="waEraseActions">
                <button
                  className="crmBtn danger"
                  disabled={eraseBusy || !erasePhone.trim()}
                  onClick={() => void erase()}
                  type="button"
                >
                  {eraseBusy ? "عم بنمحي…" : "امحيه نهائياً"}
                </button>
                <button className="crmBtn quiet" onClick={() => setErasing(false)} type="button">
                  تراجع
                </button>
              </div>
            </div>
          )}

          <div className="waMessages">
            {messages.map((message) => (
              <div className={`waBubble ${message.direction}`} key={message.id}>
                <MessageBody message={message} />
                <span className="waWhen">
                  {message.channel === "app" ? (
                    <span className="labelChip tiny waApp" title="من تطبيق أفكار">
                      آب
                    </span>
                  ) : null}
                  {ago(message.createdAt)}
                  {message.direction === "outgoing" ? <StatusTicks status={message.status} /> : null}
                </span>
              </div>
            ))}
            <div ref={bottom} />
          </div>

          {error && <p className="crmError" style={{ margin: "0 12px 8px" }}>{error}</p>}

          {/*
            A template reaches her whether the window is open or shut, so
            the picker is offered in both states — it is simply the only
            thing that works in one of them.
          */}
          {canSend && picking ? (
            <div className="waTemplates">
              <div className="waRailHead">
                <span className="waTitle">قالب معتمد</span>
                <button className="crmBtn" onClick={() => setPicking(false)} type="button">
                  إلغاء
                </button>
              </div>
              {needsLink ? (
                /*
                 * القالب بدّه رابط استمارة.
                 *
                 * 🔑 **بتنختار الدفعة، مش بينلزق توكن.** التوكن سلسلة
                 * عشوائية ما إلها معنى للي بيبعت، واللزق الغلط بيبعت
                 * المنتسبة لاستمارة دفعة تانية — وما في إشي بالرسالة
                 * بيبيّن الفرق.
                 */
                <>
                  <p className="crmRowDetail" style={{ marginTop: 0 }}>
                    «{needsLink.name}» بدّه رابط استمارة. أي دفعة؟
                  </p>
                  {cleanPaths.filter((path) => path.formToken).length ? (
                    cleanPaths
                      .filter((path) => path.formToken)
                      .map((path) => (
                        <button
                          className="waTemplate"
                          disabled={sending}
                          key={path.groupId}
                          onClick={() => void sendTemplate(needsLink, [path.formToken as string])}
                          type="button"
                        >
                          <strong>{path.name}</strong>
                          <span>بتبلش الأحد {path.startDate}</span>
                        </button>
                      ))
                  ) : (
                    <p className="crmEmpty">ما في دفعة كلين مفتوحة إلها استمارة.</p>
                  )}
                  <button className="crmBtn" onClick={() => setNeedsLink(null)} type="button">
                    رجوع للقوالب
                  </button>
                </>
              ) : templates.length ? (
                templates.map((template) => (
                  <button
                    className="waTemplate"
                    disabled={sending}
                    key={`${template.name}:${template.language}`}
                    onClick={() => void sendTemplate(template)}
                    type="button"
                  >
                    <strong>{template.name}</strong>
                    <span>{template.bodyText.slice(0, 90)}</span>
                    {template.urlButtonIndexes?.length ? <span>↪ بدّه رابط استمارة</span> : null}
                  </button>
                ))
              ) : (
                <p className="crmEmpty">بنحمّل القوالب…</p>
              )}
            </div>
          ) : null}

          {canSend ? (
            <div className="waCompose">
              {file ? (
                <div className="waFilePicked">
                  {/* الصوتية بتنسمع قبل ما تنبعت — تسجيل ما حدا سمعه
                      بينبعت وفيه ضجّة أو نصّه ناقص وما بينرجع عنه. */}
                  {file.type.startsWith("audio/") ? (
                    <audio className="waAudio" controls preload="metadata" src={URL.createObjectURL(file)} />
                  ) : (
                    <>📎 {file.name}</>
                  )}
                  <button className="crmBtn" onClick={() => setFile(null)} type="button">
                    شيلي
                  </button>
                </div>
              ) : null}

              {canWrite ? (
                <textarea
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                      void (file ? sendFile() : send());
                    }
                  }}
                  placeholder={file ? "تعليق على الملف (اختياري)…" : "اكتبي الرد…"}
                  value={draft}
                />
              ) : (
                <p className="crmNote waClosed">
                  مرّ أكتر من 24 ساعة على آخر رسالة منها — الوصول هلق بدّه قالب معتمد.
                </p>
              )}

              {recording ? (
                <div className="waRecording">
                  <span className="waRecDot" />
                  <strong>{recordClock(recordSeconds)}</strong>
                  <span className="grow">عم بنسجّل…</span>
                  <button className="crmBtn" onClick={() => stopRecording(true)} type="button">
                    إلغاء
                  </button>
                  <button className="crmBtn primary" onClick={() => stopRecording(false)} type="button">
                    تمّت
                  </button>
                </div>
              ) : null}

              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                {canWrite ? (
                  <label className="crmBtn" style={{ cursor: "pointer" }} title="أرفقي ملف">
                    📎
                    <input
                      hidden
                      accept={channel === "app" ? "image/jpeg,image/png,image/webp,audio/*" : undefined}
                      onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                      type="file"
                    />
                  </label>
                ) : null}

                {canWrite && !recording && !file ? (
                  <button className="crmBtn" onClick={() => void startRecording()} title="رسالة صوتية" type="button">
                    🎤
                  </button>
                ) : null}

                <button className="crmBtn" disabled={sending} onClick={() => void openTemplates()} type="button">
                  قالب
                </button>

                {canWrite ? (
                  <button
                    className="crmBtn primary"
                    disabled={sending || (!draft.trim() && !file)}
                    onClick={() => void (file ? sendFile() : send())}
                    type="button"
                  >
                    {sending ? "…" : "إرسال"}
                  </button>
                ) : null}
              </div>
            </div>
          ) : (
            <p className="crmNote waClosed">ما عندك صلاحية إرسال.</p>
          )}
        </div>
      )}
    </aside>
  );
}
