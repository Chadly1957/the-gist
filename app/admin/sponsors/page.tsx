"use client";
import { WorkspaceAnchor } from "@/components/workspace/WorkspaceLink";

import { workspaceFetch, workspacePath } from "@/lib/workspace-client";
import { defaultKitEmailBody } from "@/lib/sponsor-slug";

import { useEffect, useRef, useState, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import SponsorPreview from "@/components/SponsorPreview";
import SponsorNurture from "@/components/admin/SponsorNurture";
import { MediaKitModal, MediaKitTemplatesCard } from "@/components/admin/MediaKit";
import UrlInput from "@/components/UrlInput";
import MultiDateCalendar from "@/components/MultiDateCalendar";
import { PARTNER_CATEGORIES } from "@/lib/partner-categories";
import { slugifyBusiness } from "@/lib/directory-profile";
import {
  EMPTY_AUTOFILL_RICH,
  mergeAutofillFields,
  type AutofillRichState,
} from "@/lib/autofill-merge";

interface Spotlight {
  id: string;
  sponsorId: string;
  businessName: string;
  logoUrl: string | null;
  description: string;
  ctaLabel: string;
  ctaUrl: string;
  category: string | null;
  status: string;
  shownCount: number;
  lastShownAt: string | null;
  createdAt: string;
  sponsor: { businessName: string; contactName: string; email: string; magicToken: string };
  starred: { id: string; status: string; startedAt: string | null; currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean; source?: string } | null;
  premium: { id: string; status: string; startedAt: string | null; currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean; source?: string } | null;
}

interface Booking {
  id: string;
  sponsorId: string;
  type: string;
  date: string;
  status: string;
  isPaid: boolean;
  isComp: boolean;
  headline: string;
  body: string;
  ctaUrl: string;
  ctaLabel: string;
  imageUrl: string | null;
  presentingBlurb: string | null;
  adminNotes: string | null;
  deliveredAt: string | null;
  clicks?: number;
  createdAt: string;
  sponsor: { businessName: string; contactName: string; email: string };
}

interface Profile {
  id: string;
  businessName: string;
  contactName: string;
  email: string;
  phone: string | null;
  personalCell: string | null;
  textingOptInAt: string | null;
  website: string | null;
  active: boolean;
  notes: string | null;
  createdAt: string;
  portalUrl: string;
  joinUrl: string;
  lastKitSentAt: string | null;
}

interface WeekBooking {
  id: string;
  weekStart: string;
  tier: string;
  status: string;
  amountCents: number;
  businessName: string;
  contactName: string;
  email: string;
  website: string | null;
  logoUrl: string;
  aboutText: string;
  chadWritesCopy: boolean;
  finalAdCopy: string | null;
  copyFinalizedAt: string | null;
  createdAt: string;
}

interface CopyTask extends WeekBooking {}

interface TierAvailability {
  tier: string;
  state: string;
  taken: number;
  slots: number;
}

interface WeekAvail {
  weekStart: string;
  label: string;
  tiers: TierAvailability[];
}

interface SponsorInvoiceRow {
  id: string;
  kind: string;
  amountCents: number;
  title: string | null;
  description: string | null;
  dueAt: string | null;
  status: string;
  hostedInvoiceUrl: string | null;
  stripeSubscriptionId: string | null;
  bookingId: string | null;
  spotlightId: string | null;
  createdAt: string;
  paidAt: string | null;
  sponsor: { businessName: string; contactName: string; email: string };
}

const INVOICE_KIND_LABELS: Record<string, string> = {
  premium_directory: "Premium Directory",
  starred_board: "Starred Community Partners",
  sponsor_week: "7-Issue Featured Campaign",
  package_local_visibility: "Local Visibility package",
  package_customer_action: "Customer Action package",
  package_presenting_partner: "Presenting Partner package",
  custom: "Custom invoice",
};

// "MMM d - MMM d" for a Monday weekStart, e.g. "Sep 28 - Oct 2".
function formatWeekLabel(weekStart: string) {
  const [y, m, d] = weekStart.split("-").map(Number);
  const start = new Date(y, m - 1, d);
  const end = new Date(y, m - 1, d + 4);
  const opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" };
  return `${start.toLocaleDateString("en-US", opts)} - ${end.toLocaleDateString("en-US", opts)}`;
}

function tierLabel(tier: string) {
  return tier === "presenting" ? "Presenting" : tier === "standard" ? "Standard" : tier;
}

const STATUS_COLORS: Record<string, string> = {
  pending: "bg-yellow-50 text-yellow-700",
  pending_review: "bg-yellow-50 text-yellow-700",
  pending_payment: "bg-orange-50 text-orange-700",
  approved: "bg-green-50 text-green-700",
  expired: "bg-gray-100 text-gray-500",
  rejected: "bg-red-50 text-red-600",
  completed: "bg-gray-100 text-gray-500",
  // SponsorInvoice statuses (Invoices tab).
  open: "bg-orange-50 text-orange-700",
  paid: "bg-green-50 text-green-700",
  void: "bg-gray-100 text-gray-500",
  cancelled: "bg-gray-100 text-gray-500",
  uncollectible: "bg-red-50 text-red-600",
};

const STATUS_LABELS: Record<string, string> = {
  pending_review: "Pending Review",
  pending_payment: "Awaiting Payment",
  open: "Sent · Awaiting Payment",
  void: "Void",
};

function StatusBadge({ status }: { status: string }) {
  const label = STATUS_LABELS[status] ?? (status.charAt(0).toUpperCase() + status.slice(1));
  return <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${STATUS_COLORS[status] || "bg-gray-100 text-gray-500"}`}>{label}</span>;
}

function BookingsCalendar({
  bookings,
  year,
  month,
  onPrev,
  onNext,
  onDateClick,
}: {
  bookings: Booking[];
  year: number;
  month: number;
  onPrev: () => void;
  onNext: () => void;
  onDateClick?: (date: string) => void;
}) {
  const todayStr = new Date().toISOString().split("T")[0];
  const firstDay = new Date(year, month, 1);
  const startOffset = firstDay.getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: (number | null)[] = [
    ...Array(startOffset).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  const monthLabel = new Date(year, month).toLocaleDateString("en-US", { month: "long", year: "numeric" });

  const byDate = new Map<string, Booking[]>();
  for (const b of bookings) {
    if (!["approved", "pending_review", "pending_payment"].includes(b.status)) continue;
    const existing = byDate.get(b.date) ?? [];
    existing.push(b);
    byDate.set(b.date, existing);
  }

  function pad(n: number) { return String(n).padStart(2, "0"); }

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-4 mb-4">
      <div className="flex items-center justify-between mb-3">
        <button onClick={onPrev} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500 text-lg leading-none">‹</button>
        <h3 className="text-sm font-semibold text-gray-800">{monthLabel}</h3>
        <button onClick={onNext} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500 text-lg leading-none">›</button>
      </div>

      <div className="grid grid-cols-7 mb-1">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
          <div key={d} className="text-center text-[10px] font-semibold text-gray-400 py-1">{d}</div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-0.5">
        {cells.map((day, i) => {
          if (!day) return <div key={i} className="min-h-[60px]" />;
          const dateStr = `${year}-${pad(month + 1)}-${pad(day)}`;
          const dayBookings = byDate.get(dateStr) ?? [];
          const isToday = dateStr === todayStr;

          const clickable = !!onDateClick;

          return (
            <div
              key={i}
              onClick={() => clickable && onDateClick!(dateStr)}
              className={`min-h-[60px] p-1 rounded-lg ${isToday ? "ring-2 ring-green-500 ring-inset" : ""} ${dayBookings.length > 0 ? "bg-gray-50" : ""} ${clickable ? "cursor-pointer hover:bg-green-50 transition-colors" : ""}`}
            >
              <div className={`text-[11px] font-semibold mb-0.5 w-5 h-5 flex items-center justify-center rounded-full ${isToday ? "bg-green-600 text-white" : "text-gray-500"}`}>
                {day}
              </div>
              <div className="space-y-0.5">
                {dayBookings.map((b) => (
                  <div
                    key={b.id}
                    title={`${b.sponsor.businessName} — ${b.type === "presenting" ? "Presenting" : b.type === "callout" ? "Callout" : "Standard"} (${b.status === "approved" ? "Approved" : "Pending"})`}
                    className={`text-[9px] font-bold px-1 py-px rounded leading-tight truncate ${
                      b.status === "pending_review"
                        ? "bg-amber-100 text-amber-700"
                        : b.type === "presenting"
                        ? "bg-blue-100 text-blue-700"
                        : b.type === "callout"
                        ? "bg-purple-100 text-purple-700"
                        : "bg-green-100 text-green-700"
                    }`}
                  >
                    {b.type === "presenting" ? "PRE" : b.type === "callout" ? "CAL" : "STD"} · {b.sponsor.businessName.slice(0, 7)}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-3 pt-3 border-t border-gray-100 flex flex-wrap gap-x-4 gap-y-1">
        <span className="flex items-center gap-1.5 text-[11px] text-gray-500">
          <span className="w-6 h-3 rounded bg-green-100 inline-block shrink-0" />Approved Standard
        </span>
        <span className="flex items-center gap-1.5 text-[11px] text-gray-500">
          <span className="w-6 h-3 rounded bg-blue-100 inline-block shrink-0" />Approved Presenting
        </span>
        <span className="flex items-center gap-1.5 text-[11px] text-gray-500">
          <span className="w-6 h-3 rounded bg-purple-100 inline-block shrink-0" />Approved Callout
        </span>
        <span className="flex items-center gap-1.5 text-[11px] text-gray-500">
          <span className="w-6 h-3 rounded bg-amber-100 inline-block shrink-0" />Pending Review
        </span>
      </div>
    </div>
  );
}

function AdminSponsorsContent() {
  const searchParams = useSearchParams();
  const validTabs = ["weekly", "spotlights", "invoices", "bookings", "profiles", "nurture", "pricing"] as const;
  const initialTab = validTabs.includes(searchParams.get("tab") as (typeof validTabs)[number])
    ? (searchParams.get("tab") as (typeof validTabs)[number])
    : "weekly";
  const highlightId = searchParams.get("highlight") || "";
  const [tab, setTab] = useState<(typeof validTabs)[number]>(initialTab);
  const [spotlights, setSpotlights] = useState<Spotlight[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [weekBookings, setWeekBookings] = useState<WeekBooking[]>([]);
  const [copyQueue, setCopyQueue] = useState<CopyTask[]>([]);
  const [weekAvail, setWeekAvail] = useState<WeekAvail[]>([]);
  const [copyDrafts, setCopyDrafts] = useState<Record<string, string>>({});
  const [finalizingId, setFinalizingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);

  // Bookings calendar
  const [calYear, setCalYear] = useState(() => new Date().getFullYear());
  const [calMonth, setCalMonth] = useState(() => new Date().getMonth());

  function calPrev() {
    if (calMonth === 0) { setCalMonth(11); setCalYear((y) => y - 1); }
    else setCalMonth((m) => m - 1);
  }
  function calNext() {
    if (calMonth === 11) { setCalMonth(0); setCalYear((y) => y + 1); }
    else setCalMonth((m) => m + 1);
  }

  // Sponsor email compose
  const [emailTarget, setEmailTarget] = useState<Profile | "bulk" | null>(null);
  const [emailSubject, setEmailSubject] = useState("");
  const [emailBody, setEmailBody] = useState("");
  const [emailSending, setEmailSending] = useState(false);
  const [emailResult, setEmailResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [bulkExcluded, setBulkExcluded] = useState<Set<string>>(new Set());

  function openEmail(target: Profile | "bulk") {
    setEmailTarget(target);
    setEmailSubject("");
    setEmailBody("");
    setEmailResult(null);
    setBulkExcluded(new Set());
  }

  function closeEmail() {
    setEmailTarget(null);
    setEmailSubject("");
    setEmailBody("");
    setEmailResult(null);
    setBulkExcluded(new Set());
  }

  async function sendSponsorEmail() {
    setEmailSending(true);
    setEmailResult(null);
    const payload =
      emailTarget === "bulk"
        ? { bulk: true, subject: emailSubject, htmlBody: emailBody, excludedIds: Array.from(bulkExcluded) }
        : { profileId: (emailTarget as Profile).id, subject: emailSubject, htmlBody: emailBody };
    try {
      const res = await workspaceFetch("/api/admin/sponsors/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (res.ok) {
        const msg =
          emailTarget === "bulk"
            ? `Sent to ${data.sent} sponsor${data.sent !== 1 ? "s" : ""}${data.failed > 0 ? `, ${data.failed} failed` : ""}.`
            : "Email sent!";
        setEmailResult({ ok: true, message: msg });
      } else {
        setEmailResult({ ok: false, message: data.error || "Send failed." });
      }
    } catch {
      setEmailResult({ ok: false, message: "Network error." });
    }
    setEmailSending(false);
  }

  // Sponsor Amp Kit: landing-URL copy state + kit email compose
  const [workspaceName, setWorkspaceName] = useState("");
  const [workspaceArea, setWorkspaceArea] = useState("");
  const [copiedJoinId, setCopiedJoinId] = useState<string | null>(null);
  const [copiedUpgradeId, setCopiedUpgradeId] = useState<string | null>(null);
  const [kitTarget, setKitTarget] = useState<Profile | null>(null);
  const [kitTo, setKitTo] = useState("");
  const [kitSubject, setKitSubject] = useState("");
  const [kitBody, setKitBody] = useState("");
  const [kitFiles, setKitFiles] = useState<File[]>([]);
  const [kitAttachQr, setKitAttachQr] = useState(true);
  const [kitSending, setKitSending] = useState(false);
  const [kitResult, setKitResult] = useState<{ ok: boolean; message: string } | null>(null);
  const kitFileRef = useRef<HTMLInputElement>(null);
  const [mediaKitTarget, setMediaKitTarget] = useState<Profile | null>(null);

  async function copyJoinUrl(p: Profile) {
    try {
      await navigator.clipboard.writeText(p.joinUrl);
      setCopiedJoinId(p.id);
      setTimeout(() => setCopiedJoinId((cur) => (cur === p.id ? null : cur)), 2000);
    } catch {
      // Clipboard unavailable (permissions); the URL is visible to copy by hand.
    }
  }

  async function copyUpgradeUrl(p: Profile) {
    // Explicit upgrade intent: land on the listing/upgrade view. Generic
    // portal links land on the overview dashboard instead.
    const url = p.portalUrl.includes("view=spotlight") ? p.portalUrl : `${p.portalUrl}&view=spotlight`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUpgradeId(p.id);
      setTimeout(() => setCopiedUpgradeId((cur) => (cur === p.id ? null : cur)), 2000);
    } catch {
      // Clipboard unavailable (permissions); the URL is visible to copy by hand.
    }
  }

  function openKit(p: Profile) {
    setKitTarget(p);
    setKitTo(p.email);
    setKitSubject(`Your Gist partner kit for ${p.businessName}`);
    setKitBody(
      defaultKitEmailBody({
        contactName: p.contactName,
        businessName: p.businessName,
        landingUrl: p.joinUrl,
        newsletterName: workspaceName,
        area: workspaceArea,
      })
    );
    setKitFiles([]);
    setKitAttachQr(true);
    setKitResult(null);
  }

  function closeKit() {
    setKitTarget(null);
    setKitFiles([]);
    setKitResult(null);
  }

  async function sendKit() {
    if (!kitTarget) return;
    setKitSending(true);
    setKitResult(null);
    try {
      const fd = new FormData();
      fd.append("to", kitTo);
      fd.append("subject", kitSubject);
      fd.append("body", kitBody);
      fd.append("attachQr", kitAttachQr ? "true" : "false");
      for (const f of kitFiles) fd.append("files", f);
      const res = await workspaceFetch(`/api/admin/sponsors/profiles/${kitTarget.id}/kit-email`, {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (res.ok) {
        setKitResult({ ok: true, message: `Kit sent to ${kitTo} with ${data.attachments?.length ?? 0} attachment${(data.attachments?.length ?? 0) !== 1 ? "s" : ""}.` });
        load();
      } else {
        setKitResult({ ok: false, message: data.error || "Send failed." });
      }
    } catch {
      setKitResult({ ok: false, message: "Network error." });
    }
    setKitSending(false);
  }

  // New booking modal (triggered by calendar date click)
  const [newBookingDate, setNewBookingDate] = useState<string | null>(null);
  const [newBookingDates, setNewBookingDates] = useState<string[]>([]);
  const [newBookingForm, setNewBookingForm] = useState({
    profileId: "",
    type: "in_article",
    headline: "",
    body: "",
    ctaUrl: "",
    ctaLabel: "",
    imageUrl: "",
    presentingBlurb: "",
  });
  const [newBookingAutoFilled, setNewBookingAutoFilled] = useState(false);
  const [newBookingSubmitting, setNewBookingSubmitting] = useState(false);
  const [newBookingError, setNewBookingError] = useState<string | null>(null);
  const [newBookingUploading, setNewBookingUploading] = useState(false);
  const [newBookingUploadError, setNewBookingUploadError] = useState<string | null>(null);
  const newBookingFileRef = useRef<HTMLInputElement>(null);
  const [editBookingUploading, setEditBookingUploading] = useState(false);
  const [editBookingUploadError, setEditBookingUploadError] = useState<string | null>(null);
  const editBookingFileRef = useRef<HTMLInputElement>(null);

  async function handleEditBookingImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setEditBookingUploading(true);
    setEditBookingUploadError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await workspaceFetch("/api/admin/upload", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) {
        setEditBookingUploadError(data.error || "Upload failed.");
      } else {
        setBookingForm((f) => ({ ...f, imageUrl: data.url }));
      }
    } catch {
      setEditBookingUploadError("Upload failed. Check your connection.");
    } finally {
      setEditBookingUploading(false);
      if (editBookingFileRef.current) editBookingFileRef.current.value = "";
    }
  }

  async function handleNewBookingImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setNewBookingUploading(true);
    setNewBookingUploadError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await workspaceFetch("/api/admin/upload", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) {
        setNewBookingUploadError(data.error || "Upload failed.");
      } else {
        setNewBookingForm((f) => ({ ...f, imageUrl: data.url }));
      }
    } catch {
      setNewBookingUploadError("Upload failed. Check your connection.");
    } finally {
      setNewBookingUploading(false);
      if (newBookingFileRef.current) newBookingFileRef.current.value = "";
    }
  }

  function openNewBookingModal(date: string) {
    setNewBookingDate(date);
    setNewBookingDates([date]);
    setNewBookingForm({ profileId: "", type: "in_article", headline: "", body: "", ctaUrl: "", ctaLabel: "", imageUrl: "", presentingBlurb: "" });
    setNewBookingAutoFilled(false);
    setNewBookingError(null);
  }

  function closeNewBookingModal() {
    setNewBookingDate(null);
    setNewBookingDates([]);
    setNewBookingError(null);
  }

  async function submitNewBooking() {
    if (newBookingDates.length === 0) { setNewBookingError("Select at least one date."); return; }
    setNewBookingSubmitting(true);
    setNewBookingError(null);
    try {
      const res = await workspaceFetch("/api/admin/sponsors/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...newBookingForm, dates: newBookingDates }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNewBookingError(data.error || "Failed to create booking.");
        setNewBookingSubmitting(false);
        return;
      }
      closeNewBookingModal();
      load();
    } catch {
      setNewBookingError("Network error.");
    }
    setNewBookingSubmitting(false);
  }

  // Edit forms
  const [editingSpotlightId, setEditingSpotlightId] = useState<string | null>(null);
  const [spotlightForm, setSpotlightForm] = useState({ businessName: "", logoUrl: "", description: "", ctaLabel: "", ctaUrl: "", category: "" });

  // Add business by hand (Spotlights tab): same free listing the
  // reader-facing signup creates, without leaving the admin panel.
  // Lands in the workspace currently switched to.
  const [showAddBusiness, setShowAddBusiness] = useState(false);
  const [addBusinessForm, setAddBusinessForm] = useState({
    businessName: "", contactName: "", email: "", phone: "", website: "",
    description: "", category: "", ctaLabel: "Visit Website", logoUrl: "",
    status: "active", sendConfirmationEmail: false,
  });
  const [addBusinessSubmitting, setAddBusinessSubmitting] = useState(false);
  const [addBusinessError, setAddBusinessError] = useState<string | null>(null);
  const [addBusinessOk, setAddBusinessOk] = useState<string | null>(null);
  const [addBusinessUploading, setAddBusinessUploading] = useState(false);
  // Smart fill: same website auto-fill as the reader signup (script
  // extraction + Qwen polish). Fills blank fields only; anything Chad
  // typed stays. Rich directory fields ride along on submit and land
  // on the profile via the shared creation path.
  const [addBusinessRich, setAddBusinessRich] = useState<AutofillRichState>({ ...EMPTY_AUTOFILL_RICH });
  const [addBusinessFillBusy, setAddBusinessFillBusy] = useState(false);
  const [addBusinessFillNote, setAddBusinessFillNote] = useState<string | null>(null);
  const [addBusinessFillError, setAddBusinessFillError] = useState<string | null>(null);
  const [showAddBusinessRich, setShowAddBusinessRich] = useState(false);
  const addBusinessFileRef = useRef<HTMLInputElement>(null);
  const [editingBookingId, setEditingBookingId] = useState<string | null>(null);
  const [bookingForm, setBookingForm] = useState({ type: "in_article", date: "", headline: "", body: "", ctaUrl: "", ctaLabel: "", imageUrl: "", presentingBlurb: "", isComp: false });
  const [bookingAutoFilled, setBookingAutoFilled] = useState(false);

  // Pricing state
  const [prices, setPrices] = useState({
    sponsorship_price_spotlight: "Free",
    sponsorship_price_starred: "$40/month",
    sponsorship_price_premium: "$20/month",
    sponsorship_price_in_article: "$15/day",
    sponsorship_price_presenting: "$25/day",
  });
  const [priceSaving, setPriceSaving] = useState(false);
  const [priceSaved, setPriceSaved] = useState(false);

  // Starred Community Partners count for this workspace (from /api/admin/sponsors).
  const [starredCount, setStarredCount] = useState(0);
  const [starredMax, setStarredMax] = useState(5);

  // Premium Directory count for this workspace (from /api/admin/sponsors).
  const [premiumCount, setPremiumCount] = useState(0);

  // Admin-sent sponsor invoices (Invoices tab + Send invoice modal).
  const [invoices, setInvoices] = useState<SponsorInvoiceRow[]>([]);
  const [invoiceTarget, setInvoiceTarget] = useState<{ sponsorId: string; spotlightId?: string; businessName: string; email?: string } | null>(null);
  const [invoiceForm, setInvoiceForm] = useState({
    kind: "premium_directory",
    weekStart: "",
    title: "",
    amount: "",
    details: "",
    daysUntilDue: "7",
    // One key per modal open, reused on every submit attempt, so a
    // double-click or retry can never email a second custom invoice.
    idempotencyKey: "",
  });
  const [invoiceSubmitting, setInvoiceSubmitting] = useState(false);
  const [invoiceError, setInvoiceError] = useState<string | null>(null);
  const [invoiceOk, setInvoiceOk] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    try {
      const [sponsorRes, settingsRes, invoicesRes] = await Promise.all([
        workspaceFetch("/api/admin/sponsors"),
        workspaceFetch("/api/admin/settings"),
        workspaceFetch("/api/admin/sponsors/invoices"),
      ]);
      const data = await sponsorRes.json();
      const settingsData = await settingsRes.json();
      const invoicesData = await invoicesRes.json().catch(() => ({}));
      setInvoices(Array.isArray(invoicesData.invoices) ? invoicesData.invoices : []);
      setSpotlights(data.spotlights || []);
      setStarredCount(typeof data.starredCount === "number" ? data.starredCount : 0);
      setStarredMax(typeof data.starredMax === "number" ? data.starredMax : 5);
      setPremiumCount(typeof data.premiumCount === "number" ? data.premiumCount : 0);
      setBookings(data.bookings || []);
      setProfiles(data.profiles || []);
      setWorkspaceName(data.workspaceName || "");
      setWorkspaceArea(data.workspaceArea || "");
      setPrices((p) => ({ ...p, ...Object.fromEntries(
        Object.entries(settingsData.settings || {}).filter(([k]) => k.startsWith("sponsorship_price_"))
      )}));
    } catch (err) {
      console.error("[sponsors] load failed:", err);
    } finally {
      setLoading(false);
    }
    loadWeekly();
  }

  useEffect(() => { load(); }, []);

  // Deep link from notification emails: ?tab=weekly&highlight=<bookingId>
  useEffect(() => {
    if (!highlightId || copyQueue.length === 0) return;
    const el = document.getElementById(`booking-${highlightId}`);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [highlightId, copyQueue]);

  async function loadWeekly() {
    try {
      const [wbRes, cqRes, waRes] = await Promise.all([
        workspaceFetch("/api/admin/sponsors/week-bookings"),
        workspaceFetch("/api/admin/sponsors/copy-queue"),
        workspaceFetch("/api/sponsor/weeks"),
      ]);
      const wb = await wbRes.json();
      const cq = await cqRes.json();
      const wa = await waRes.json();
      setWeekBookings(Array.isArray(wb) ? wb : []);
      setCopyQueue(Array.isArray(cq) ? cq : []);
      setWeekAvail(wa.weeks || []);
    } catch (err) {
      console.error("[sponsors] weekly load failed:", err);
    }
  }

  async function finalizeCopy(bookingId: string) {
    const copy = (copyDrafts[bookingId] || "").trim();
    if (!copy) { alert("Write the final ad copy first."); return; }
    setFinalizingId(bookingId);
    try {
      const res = await workspaceFetch("/api/admin/sponsors/copy-queue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId, finalAdCopy: copy }),
      });
      if (!res.ok) { alert("Failed to finalize copy."); return; }
      setCopyDrafts((d) => { const n = { ...d }; delete n[bookingId]; return n; });
      await loadWeekly();
    } finally {
      setFinalizingId(null);
    }
  }

  // Admin direct ad placement (spec section 12): book a full week or place
  // ads on individual days, paid (offline) or $0 comp/house.
  const [placeMode, setPlaceMode] = useState<"week" | "day">("week");
  const [placeForm, setPlaceForm] = useState({
    profileId: "",
    tier: "standard",
    weekStart: "",
    date: "",
    headline: "",
    body: "",
    ctaUrl: "",
    ctaLabel: "",
    imageUrl: "",
    isComp: false,
  });
  const [placeSubmitting, setPlaceSubmitting] = useState(false);
  const [placeError, setPlaceError] = useState<string | null>(null);
  const [placeOk, setPlaceOk] = useState<string | null>(null);

  function setPlace<K extends keyof typeof placeForm>(k: K, v: (typeof placeForm)[K]) {
    setPlaceForm((f) => ({ ...f, [k]: v }));
  }

  // What the place-ad form was auto-filled from, if anything.
  const [autofillNote, setAutofillNote] = useState<string | null>(null);

  // Auto-fill the ad creative when a business is picked: reuse that sponsor's
  // most recent previous ad (matched by email, unique per workspace), falling
  // back to their Community Board spotlight listing, then to the profile's
  // website for the link URL.
  // Match by profile id: one email can own several businesses, so matching by
  // email would mix their creatives together.
  function autofillPlaceForm(profileId: string) {
    const profile = profiles.find((p) => p.id === profileId);
    const prevAd = profile
      ? bookings
          .filter((b) => b.sponsorId === profileId && (b.headline || b.body))
          .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))[0]
      : undefined;
    const spotlight = profile
      ? spotlights
          .filter((s) => s.sponsorId === profileId && s.status !== "expired")
          .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))[0]
      : undefined;
    setAutofillNote(
      prevAd
        ? `Filled from their ${new Date(prevAd.date + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" })} ad — edit freely.`
        : spotlight
          ? "Filled from their Community Board listing — edit freely."
          : null
    );
    setPlaceForm((f) => ({
      ...f,
      profileId,
      headline: prevAd?.headline ?? spotlight?.businessName ?? "",
      body: prevAd?.body ?? spotlight?.description ?? "",
      ctaUrl: prevAd?.ctaUrl ?? spotlight?.ctaUrl ?? profile?.website ?? "",
      ctaLabel: prevAd?.ctaLabel ?? spotlight?.ctaLabel ?? "",
      imageUrl: prevAd?.imageUrl ?? spotlight?.logoUrl ?? "",
    }));
  }

  async function submitPlaceAd() {
    setPlaceError(null);
    setPlaceOk(null);
    if (!placeForm.profileId) { setPlaceError("Pick a business."); return; }
    if (!placeForm.headline.trim() || !placeForm.body.trim() || !placeForm.ctaUrl.trim()) {
      setPlaceError("Headline, body, and link are required.");
      return;
    }
    setPlaceSubmitting(true);
    try {
      const type = placeForm.tier === "presenting" ? "presenting" : "in_article";
      const res = placeMode === "week"
        ? await workspaceFetch("/api/admin/sponsors/week-bookings", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              sponsorId: placeForm.profileId,
              tier: placeForm.tier,
              weekStart: placeForm.weekStart,
              headline: placeForm.headline.trim(),
              body: placeForm.body.trim(),
              ctaUrl: placeForm.ctaUrl.trim(),
              ctaLabel: placeForm.ctaLabel.trim(),
              imageUrl: placeForm.imageUrl.trim(),
              isComp: placeForm.isComp,
            }),
          })
        : await workspaceFetch("/api/admin/sponsors/bookings", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              profileId: placeForm.profileId,
              type,
              date: placeForm.date,
              headline: placeForm.headline.trim(),
              body: placeForm.body.trim(),
              ctaUrl: placeForm.ctaUrl.trim(),
              ctaLabel: placeForm.ctaLabel.trim() || "Learn More",
              imageUrl: placeForm.imageUrl.trim(),
              isComp: placeForm.isComp,
            }),
          });
      const data = await res.json();
      if (!res.ok) {
        setPlaceError(data.error || "Placement failed.");
        setPlaceSubmitting(false);
        return;
      }
      const n = placeMode === "week" ? 5 : 1;
      setPlaceOk(
        placeForm.isComp
          ? `Comp placement created (${n} day${n > 1 ? "s" : ""}). Marked COMP in admin, renders like a normal ad.`
          : `Ad placed for ${n} day${n > 1 ? "s" : ""}.`
      );
      setPlaceForm((f) => ({ ...f, headline: "", body: "", ctaUrl: "", ctaLabel: "", imageUrl: "", isComp: false }));
      load();
      loadWeekly();
    } catch {
      setPlaceError("Network error.");
    }
    setPlaceSubmitting(false);
  }

  // Record an offline payment for a week booking stuck in pending_payment
  // (the BIG H case). Same fulfillment as the Stripe webhook.
  const [markPaidId, setMarkPaidId] = useState<string | null>(null);
  async function markWeekPaid(id: string) {
    if (!confirm("Record this week booking as paid? This places the ad and sends the buyer confirmation.")) return;
    setMarkPaidId(id);
    try {
      const res = await workspaceFetch(`/api/admin/sponsors/week-bookings/${id}/mark-paid`, { method: "POST" });
      if (!res.ok) { alert("Mark as paid failed."); return; }
      await loadWeekly();
    } finally {
      setMarkPaidId(null);
    }
  }

  // Per-issue standard-slot override (soft cap).
  const [slotDate, setSlotDate] = useState("");
  const [slotCount, setSlotCount] = useState("3");
  const [slotSaving, setSlotSaving] = useState(false);
  const [slotMsg, setSlotMsg] = useState<string | null>(null);
  async function saveSlotOverride() {
    setSlotMsg(null);
    if (!slotDate) { setSlotMsg("Pick a date."); return; }
    setSlotSaving(true);
    try {
      const res = await workspaceFetch("/api/admin/sponsors/day-config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date: slotDate, maxInArticle: parseInt(slotCount, 10) }),
      });
      const data = await res.json();
      setSlotMsg(res.ok ? (data.cleared ? "Override cleared (back to 2)." : `Saved: ${slotDate} allows ${data.config.maxInArticle} standard ads.`) : (data.error || "Save failed."));
    } catch {
      setSlotMsg("Network error.");
    }
    setSlotSaving(false);
  }

  async function savePrices() {
    setPriceSaving(true);
    await workspaceFetch("/api/admin/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ settings: prices }),
    });
    setPriceSaving(false);
    setPriceSaved(true);
    setTimeout(() => setPriceSaved(false), 3000);
  }

  async function updateSpotlight(id: string, patch: object) {
    await workspaceFetch(`/api/admin/sponsors/spotlight/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    load();
  }

  async function deleteSpotlight(id: string) {
    const s = spotlights.find((x) => x.id === id);
    if (s?.starred) {
      alert("Cancel the Starred subscription first — this listing has a live Starred placement.");
      return;
    }
    if (s?.premium) {
      alert("Cancel the Premium subscription first — this listing has a live Premium placement.");
      return;
    }
    if (!confirm("Delete this spotlight listing?")) return;
    await workspaceFetch(`/api/admin/sponsors/spotlight/${id}`, { method: "DELETE" });
    load();
  }

  // Cancel a Starred subscription (admin-only): the spot keeps showing
  // through the end of its paid month, then stops. No proration.
  async function cancelStarred(id: string) {
    if (!confirm("Cancel this Starred subscription? The spot keeps showing through the end of its paid month.")) return;
    await workspaceFetch(`/api/admin/starred/${id}/cancel`, { method: "POST" });
    load();
  }

  // Cancel a Premium subscription (admin-only): the spot keeps showing
  // at the top of /partners through the end of its paid month, then drops
  // back to its category section. No proration.
  async function cancelPremium(id: string) {
    if (!confirm("Cancel this Premium subscription? The spot keeps showing through the end of its paid month.")) return;
    await workspaceFetch(`/api/admin/premium/${id}/cancel`, { method: "POST" });
    load();
  }

  // Free-grant toggles: on creates a $0 granted row, off cancels it.
  // No dates, no expiry. Paid/package rows never reach this handler;
  // their buttons are disabled with the reason in the label.
  async function toggleFreeGrant(spotlightId: string, kind: "starred" | "premium", on: boolean, businessName: string) {
    const label = kind === "starred" ? "Starred" : "Premium Directory";
    if (!confirm(`Turn free ${label} ${on ? "ON" : "OFF"} for ${businessName}?`)) return;
    const res = await workspaceFetch(`/api/admin/sponsors/free-grants`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ spotlightId, kind, on }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) alert(data.error || `Could not turn free ${label} ${on ? "on" : "off"}.`);
    load();
  }

  // Send invoice modal: opened from a Spotlights row (monthly items
  // attach to that listing) or a Profiles row (the sponsor's first
  // listing is used for monthly items).
  function openInvoiceModal(target: { sponsorId: string; spotlightId?: string; businessName: string; email?: string }) {
    setInvoiceTarget(target);
    setInvoiceForm({
      kind: "premium_directory",
      weekStart: weekAvail[0]?.weekStart || "",
      title: "",
      amount: "",
      details: "",
      daysUntilDue: "7",
      idempotencyKey:
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `inv-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    });
    setInvoiceError(null);
    setInvoiceOk(null);
  }

  async function submitInvoice() {
    if (!invoiceTarget) return;
    if (invoiceForm.kind === "sponsor_week" && !invoiceForm.weekStart) {
      setInvoiceError("Pick the campaign start week.");
      return;
    }
    if (invoiceForm.kind === "custom") {
      if (!invoiceForm.title.trim()) {
        setInvoiceError("Give the invoice a title.");
        return;
      }
      const amt = Number(invoiceForm.amount.replace(/[$,]/g, ""));
      if (!Number.isFinite(amt) || amt <= 0) {
        setInvoiceError("Enter an amount over $0, like 300 or 1250.50.");
        return;
      }
      if (
        !confirm(
          `Send a $${amt.toFixed(2)} custom invoice to ${invoiceTarget.businessName}${invoiceTarget.email ? ` (${invoiceTarget.email})` : ""}? Stripe emails it now, due in ${invoiceForm.daysUntilDue} days.`
        )
      ) {
        return;
      }
    }
    setInvoiceSubmitting(true);
    setInvoiceError(null);
    try {
      const res = await workspaceFetch("/api/admin/sponsors/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sponsorId: invoiceTarget.sponsorId,
          spotlightId: invoiceTarget.spotlightId,
          kind: invoiceForm.kind,
          weekStart: invoiceForm.kind === "sponsor_week" ? invoiceForm.weekStart : undefined,
          ...(invoiceForm.kind === "custom"
            ? {
                title: invoiceForm.title.trim(),
                amount: invoiceForm.amount.trim(),
                details: invoiceForm.details.trim() || undefined,
                daysUntilDue: invoiceForm.daysUntilDue,
                idempotencyKey: invoiceForm.idempotencyKey || undefined,
              }
            : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setInvoiceError(data.error || "Could not send the invoice.");
        return;
      }
      setInvoiceOk(
        invoiceForm.kind === "custom"
          ? `Custom invoice sent to ${data.invoiceSentTo || "the sponsor"}. It shows in the Invoices tab and flips to Paid when they pay. Nothing turns on automatically.`
          : `Invoice sent to ${data.invoiceSentTo || "the sponsor"}. It turns on automatically when they pay.`
      );
      await load();
    } catch {
      setInvoiceError("Network error.");
    } finally {
      setInvoiceSubmitting(false);
    }
  }

  // Cancel an unpaid admin-sent invoice: voids/releases whatever it was
  // holding (campaign slot, Starred cap spot, duplicate guard).
  async function cancelInvoice(id: string) {
    if (!confirm("Cancel this unpaid invoice? Whatever it was holding (a campaign slot or Starred spot) is released.")) return;
    const res = await workspaceFetch(`/api/admin/sponsors/invoices/${id}/cancel`, { method: "POST" });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      alert(data.error || "Could not cancel the invoice.");
      return;
    }
    load();
  }

  function startEditSpotlight(s: Spotlight) {
    setEditingSpotlightId(s.id);
    setSpotlightForm({
      businessName: s.businessName,
      logoUrl: s.logoUrl || "",
      description: s.description,
      ctaLabel: s.ctaLabel,
      ctaUrl: s.ctaUrl,
      category: s.category || "",
    });
  }

  async function saveSpotlightEdit(id: string) {
    await updateSpotlight(id, spotlightForm);
    setEditingSpotlightId(null);
  }

  async function handleAddBusinessLogoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setAddBusinessUploading(true);
    setAddBusinessError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await workspaceFetch("/api/admin/upload", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) {
        setAddBusinessError(data.error || "Logo upload failed.");
      } else {
        setAddBusinessForm((f) => ({ ...f, logoUrl: data.url }));
      }
    } catch {
      setAddBusinessError("Logo upload failed. Check your connection.");
    } finally {
      setAddBusinessUploading(false);
      if (addBusinessFileRef.current) addBusinessFileRef.current.value = "";
    }
  }

  async function runAddBusinessAutofill() {
    const website = addBusinessForm.website.trim();
    if (!website) {
      setAddBusinessFillError("Enter the business website first, then smart fill.");
      setAddBusinessFillNote(null);
      return;
    }
    setAddBusinessFillBusy(true);
    setAddBusinessFillError(null);
    setAddBusinessFillNote(null);
    try {
      const res = await workspaceFetch("/api/sponsor/listing-autofill", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ website, facebookUrl: addBusinessRich.facebookUrl || "" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) {
        throw new Error(data.error || "Smart fill could not read that website.");
      }
      const merged = mergeAutofillFields(
        {
          businessName: addBusinessForm.businessName,
          description: addBusinessForm.description,
          category: addBusinessForm.category,
          logoUrl: addBusinessForm.logoUrl,
          phone: addBusinessForm.phone,
        },
        addBusinessRich,
        data.fields || {},
        slugifyBusiness
      );
      setAddBusinessForm((f) => ({ ...f, ...merged.form }));
      setAddBusinessRich(merged.rich);
      if (Object.values(merged.rich).some((v) => v.trim())) setShowAddBusinessRich(true);
      setAddBusinessFillNote(
        (data.aiUsed
          ? "AI-polished from their website. "
          : "Filled from their website. ") +
        (merged.filled.length ? `Filled ${merged.filled.join(", ")}. ` : "Nothing new to fill. ") +
        (merged.kept.length ? `Kept what you typed for ${merged.kept.join(", ")}. ` : "") +
        (merged.filled.indexOf("logo") >= 0 && data.fields?.logoSource
          ? `Logo found from their ${data.fields.logoSource === "facebook" ? "Facebook profile picture" : "website"}. `
          : "") +
        "Check it over before adding. Nothing is saved yet."
      );
    } catch (err) {
      setAddBusinessFillError(
        (err instanceof Error ? err.message : "Smart fill could not read that website.") +
        " No problem, fill the form in by hand."
      );
    } finally {
      setAddBusinessFillBusy(false);
    }
  }

  async function submitAddBusiness() {
    setAddBusinessSubmitting(true);
    setAddBusinessError(null);
    setAddBusinessOk(null);
    try {
      const res = await workspaceFetch("/api/admin/sponsors/spotlight", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...addBusinessForm, ...addBusinessRich }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAddBusinessError(data.error || "Could not add the business.");
        return;
      }
      const name = data.listing?.businessName || addBusinessForm.businessName;
      setAddBusinessOk(
        data.listingCreated
          ? `${name} added (${data.listing?.status || addBusinessForm.status})${data.confirmationSent ? ", confirmation email sent" : ""}.`
          : `${name} already had a listing, so it was updated instead of duplicated (${data.listing?.status || addBusinessForm.status})${data.confirmationSent ? ", confirmation email sent" : ""}.`
      );
      setAddBusinessForm({
        businessName: "", contactName: "", email: "", phone: "", website: "",
        description: "", category: "", ctaLabel: "Visit Website", logoUrl: "",
        status: "active", sendConfirmationEmail: false,
      });
      setAddBusinessRich({ ...EMPTY_AUTOFILL_RICH });
      setAddBusinessFillNote(null);
      setAddBusinessFillError(null);
      setShowAddBusinessRich(false);
      await load();
    } catch {
      setAddBusinessError("Network error.");
    } finally {
      setAddBusinessSubmitting(false);
    }
  }

  async function updateBooking(id: string, patch: object): Promise<boolean> {
    const res = await workspaceFetch(`/api/admin/sponsors/bookings/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      alert(data.error || "Booking update failed.");
      return false;
    }
    load();
    return true;
  }

  async function duplicateBooking(b: Booking) {
    const res = await workspaceFetch(`/api/admin/sponsors/bookings/${b.id}/duplicate`, { method: "POST" });
    if (!res.ok) return;
    const { booking: copy } = await res.json();
    // Insert at top of list and immediately open edit form so user can change the date
    setBookings((prev) => [copy, ...prev]);
    setBookingForm({
      type: copy.type,
      date: copy.date,
      headline: copy.headline,
      body: copy.body,
      ctaUrl: copy.ctaUrl,
      ctaLabel: copy.ctaLabel,
      imageUrl: copy.imageUrl || "",
      presentingBlurb: copy.presentingBlurb || "",
      isComp: copy.isComp === true,
    });
    setExpandedId(copy.id);
    setEditingBookingId(copy.id);
  }

  async function deleteBooking(id: string) {
    if (!confirm("Delete this booking?")) return;
    await workspaceFetch(`/api/admin/sponsors/bookings/${id}`, { method: "DELETE" });
    load();
  }

  async function deleteProfile(p: Profile) {
    if (!confirm(`Delete ${p.businessName}? This also removes their listings and ad bookings.`)) return;
    const res = await workspaceFetch(`/api/admin/sponsors/profiles/${p.id}`, { method: "DELETE" });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      alert(data.error || "Delete failed.");
      return;
    }
    load();
  }

  function startEditBooking(b: Booking) {
    setEditingBookingId(b.id);
    setBookingAutoFilled(false);
    setBookingForm({
      type: b.type,
      date: b.date,
      headline: b.headline,
      body: b.body,
      ctaUrl: b.ctaUrl,
      ctaLabel: b.ctaLabel,
      imageUrl: b.imageUrl || "",
      presentingBlurb: b.presentingBlurb || "",
      isComp: b.isComp === true,
    });
  }

  async function saveBookingEdit(id: string) {
    if (await updateBooking(id, bookingForm)) setEditingBookingId(null);
  }

  const pendingCount = spotlights.filter((s) => s.status === "pending").length + bookings.filter((b) => b.status === "pending_review").length;

  return (
    <div className="p-4 sm:p-8">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900">Sponsors</h1>
        {pendingCount > 0 && (
          <p className="text-sm text-orange-600 mt-1">{pendingCount} item{pendingCount !== 1 ? "s" : ""} pending review</p>
        )}
      </div>

      {/* Tabs */}
      <div className="flex gap-1 mb-6 border-b border-gray-200">
        {([
          { id: "weekly", label: "Weekly Packages" },
          { id: "spotlights", label: "Spotlights" },
          { id: "invoices", label: "Invoices" },
          { id: "bookings", label: "Bookings" },
          { id: "profiles", label: "Profiles" },
          { id: "nurture", label: "Nurture" },
          { id: "pricing", label: "Pricing" },
        ] as const).map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)}
            className={`px-4 py-2 text-sm font-medium transition-colors border-b-2 -mb-px ${tab === t.id ? "border-green-600 text-green-700" : "border-transparent text-gray-500 hover:text-gray-700"}`}>
            {t.label}
            {t.id === "weekly" && copyQueue.length > 0 && (
              <span className="ml-1.5 bg-orange-100 text-orange-700 text-xs font-bold px-1.5 py-0.5 rounded-full">
                {copyQueue.length}
              </span>
            )}
            {t.id === "spotlights" && (
              <span className="ml-1.5 bg-amber-100 text-amber-800 text-xs font-bold px-1.5 py-0.5 rounded-full" title="Premium Directory spots sold in this city">
                Premium {premiumCount}
              </span>
            )}
            {t.id === "spotlights" && spotlights.filter((s) => s.status === "pending").length > 0 && (
              <span className="ml-1.5 bg-orange-100 text-orange-700 text-xs font-bold px-1.5 py-0.5 rounded-full">
                {spotlights.filter((s) => s.status === "pending").length}
              </span>
            )}
            {t.id === "spotlights" && (
              <span className="ml-1.5 bg-amber-100 text-amber-800 text-xs font-bold px-1.5 py-0.5 rounded-full" title="Starred Community Partners spots sold in this city">
                Starred {starredCount}/{starredMax}
              </span>
            )}
            {t.id === "bookings" && bookings.filter((b) => b.status === "pending_review").length > 0 && (
              <span className="ml-1.5 bg-orange-100 text-orange-700 text-xs font-bold px-1.5 py-0.5 rounded-full">
                {bookings.filter((b) => b.status === "pending_review").length}
              </span>
            )}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="py-12 text-center">
          <div className="w-6 h-6 border-2 border-green-600 border-t-transparent rounded-full animate-spin mx-auto" />
        </div>
      ) : (
        <>
          {/* SPOTLIGHTS */}
          {/* WEEKLY PACKAGES */}
          {tab === "weekly" && (
            <div className="space-y-8">
              {/* Admin direct placement (spec section 12) */}
              <section className="bg-white rounded-xl border border-gray-200 p-4">
                <h2 className="text-lg font-semibold text-gray-900 mb-1">Place an ad</h2>
                <p className="text-xs text-gray-500 mb-3">
                  Book a full week or place a single day directly, for money already received offline or as a $0 comp/house placement.
                  Presenting is capped at 1 per issue on every path.
                </p>
                <div className="flex gap-2 mb-3">
                  {(["week", "day"] as const).map((m) => (
                    <button
                      key={m}
                      onClick={() => setPlaceMode(m)}
                      className={`px-3 py-1.5 text-sm font-medium rounded-lg border ${placeMode === m ? "bg-green-700 text-white border-green-700" : "border-gray-200 text-gray-600 hover:bg-gray-50"}`}
                    >
                      {m === "week" ? "Full week" : "Single day"}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <label className="text-xs text-gray-600">Business
                    <select value={placeForm.profileId} onChange={(e) => autofillPlaceForm(e.target.value)}
                      className="mt-1 w-full border border-gray-300 rounded-lg px-2 py-1.5 text-sm">
                      <option value="">Select...</option>
                      {profiles.filter((p) => p.active).map((p) => (
                        <option key={p.id} value={p.id}>{p.businessName}</option>
                      ))}
                    </select>
                    {autofillNote && (
                      <span className="block mt-1 text-gray-400">{autofillNote}</span>
                    )}
                  </label>
                  <label className="text-xs text-gray-600">Tier
                    <select value={placeForm.tier} onChange={(e) => setPlace("tier", e.target.value)}
                      className="mt-1 w-full border border-gray-300 rounded-lg px-2 py-1.5 text-sm">
                      <option value="standard">Featured Campaign (price by city)</option>
                      <option value="presenting">Presenting, legacy ($150/wk)</option>
                    </select>
                  </label>
                  {placeMode === "week" ? (
                    <label className="text-xs text-gray-600">Week
                      <select value={placeForm.weekStart} onChange={(e) => setPlace("weekStart", e.target.value)}
                        className="mt-1 w-full border border-gray-300 rounded-lg px-2 py-1.5 text-sm">
                        <option value="">Select...</option>
                        {weekAvail.map((w) => (
                          <option key={w.weekStart} value={w.weekStart}>{formatWeekLabel(w.weekStart)}</option>
                        ))}
                      </select>
                    </label>
                  ) : (
                    <label className="text-xs text-gray-600">Date
                      <input type="date" value={placeForm.date} onChange={(e) => setPlace("date", e.target.value)}
                        className="mt-1 w-full border border-gray-300 rounded-lg px-2 py-1.5 text-sm" />
                    </label>
                  )}
                  <label className="text-xs text-gray-600">Image URL
                    <input value={placeForm.imageUrl} onChange={(e) => setPlace("imageUrl", e.target.value)}
                      placeholder="https://..." className="mt-1 w-full border border-gray-300 rounded-lg px-2 py-1.5 text-sm" />
                  </label>
                  <label className="text-xs text-gray-600 col-span-2">Headline
                    <input value={placeForm.headline} onChange={(e) => setPlace("headline", e.target.value)}
                      className="mt-1 w-full border border-gray-300 rounded-lg px-2 py-1.5 text-sm" />
                  </label>
                  <label className="text-xs text-gray-600">Link URL
                    <input value={placeForm.ctaUrl} onChange={(e) => setPlace("ctaUrl", e.target.value)}
                      placeholder="https://..." className="mt-1 w-full border border-gray-300 rounded-lg px-2 py-1.5 text-sm" />
                  </label>
                  <label className="text-xs text-gray-600">Button label
                    <input value={placeForm.ctaLabel} onChange={(e) => setPlace("ctaLabel", e.target.value)}
                      placeholder="Learn More" className="mt-1 w-full border border-gray-300 rounded-lg px-2 py-1.5 text-sm" />
                  </label>
                  <label className="text-xs text-gray-600 col-span-2 md:col-span-4">Body
                    <textarea value={placeForm.body} onChange={(e) => setPlace("body", e.target.value)} rows={2}
                      className="mt-1 w-full border border-gray-300 rounded-lg px-2 py-1.5 text-sm" />
                  </label>
                </div>
                <div className="mt-3 flex items-center gap-4 flex-wrap">
                  <label className="flex items-center gap-2 text-sm text-gray-700">
                    <input type="checkbox" checked={placeForm.isComp} onChange={(e) => setPlace("isComp", e.target.checked)}
                      className="w-4 h-4 accent-green-700" />
                    $0 comp / house placement <span className="text-xs text-gray-400">(marked COMP in admin, renders like a normal ad)</span>
                  </label>
                  <button onClick={submitPlaceAd} disabled={placeSubmitting}
                    className="px-4 py-2 text-sm font-medium bg-green-700 text-white rounded-lg hover:bg-green-800 disabled:opacity-50">
                    {placeSubmitting ? "Placing..." : placeMode === "week" ? "Place week" : "Place day"}
                  </button>
                  {placeError && <span className="text-sm text-red-600">{placeError}</span>}
                  {placeOk && <span className="text-sm text-green-700">{placeOk}</span>}
                </div>
              </section>

              {/* Copy queue */}
              <section>
                <h2 className="text-lg font-semibold text-gray-900 mb-3">Copy queue</h2>
                {copyQueue.length === 0 ? (
                  <p className="text-sm text-gray-500 bg-white rounded-xl border border-gray-200 p-4">Copy queue is clear.</p>
                ) : (
                  <div className="space-y-4">
                    {copyQueue.map((task) => (
                      <div
                        key={task.id}
                        id={`booking-${task.id}`}
                        className={`bg-white rounded-xl border p-4 ${task.id === highlightId ? "border-amber-400 ring-2 ring-amber-200" : "border-gray-200"}`}
                      >
                        <div className="flex items-start gap-4">
                          {task.logoUrl && (
                            <img src={task.logoUrl} alt={task.businessName} className="w-16 h-16 object-contain rounded-lg border border-gray-100 shrink-0" />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="font-semibold text-gray-900">{task.businessName}</h3>
                              <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-blue-50 text-blue-700">{tierLabel(task.tier)}</span>
                              <span className="text-xs text-gray-500">{formatWeekLabel(task.weekStart)}</span>
                            </div>
                            <p className="text-sm text-gray-600 mt-2">{task.aboutText}</p>
                            <div className="text-xs text-gray-500 mt-1 flex flex-wrap gap-x-3">
                              <span>{task.contactName} &lt;{task.email}&gt;</span>
                              {task.website && (
                                <a href={task.website} target="_blank" rel="noreferrer" className="text-green-700 hover:underline">Website</a>
                              )}
                            </div>
                          </div>
                        </div>
                        <textarea
                          value={copyDrafts[task.id] || ""}
                          onChange={(e) => setCopyDrafts((d) => ({ ...d, [task.id]: e.target.value }))}
                          placeholder="Write the final ad copy for this week's newsletter..."
                          rows={3}
                          className="w-full mt-3 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                        />
                        <div className="mt-2 flex justify-end">
                          <button
                            onClick={() => finalizeCopy(task.id)}
                            disabled={finalizingId === task.id}
                            className="px-4 py-2 text-sm font-medium bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-50"
                          >
                            {finalizingId === task.id ? "Finalizing..." : "Mark copy finalized"}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Upcoming weeks */}
              <section>
                <h2 className="text-lg font-semibold text-gray-900 mb-3">Upcoming weeks</h2>
                <div className="bg-white rounded-xl border border-gray-200 divide-y divide-gray-100">
                  {weekAvail.length === 0 && (
                    <p className="text-sm text-gray-500 p-4">No upcoming weeks found.</p>
                  )}
                  {weekAvail.map((w) => (
                    <div key={w.weekStart} className="p-4">
                      <h3 className="text-sm font-semibold text-gray-800 mb-2">{formatWeekLabel(w.weekStart)}</h3>
                      <div className="space-y-1.5">
                        {w.tiers.map((t) => {
                          const booked = weekBookings.filter(
                            (b) => b.weekStart === w.weekStart && b.tier === t.tier && ["pending_payment", "paid", "comped", "completed"].includes(b.status)
                          );
                          return (
                            <div key={t.tier} className="flex items-baseline gap-3 text-sm">
                              <span className="w-40 shrink-0 font-medium text-gray-700">
                                {tierLabel(t.tier)} {t.taken}/{t.slots}
                              </span>
                              <span className="text-gray-600 truncate flex-1">
                                {booked.length > 0 ? booked.map((b) => (
                                  <span key={b.id} className="mr-3 whitespace-nowrap">
                                    {b.businessName}
                                    {b.status === "comped" && (
                                      <span className="ml-1 text-xs bg-purple-50 text-purple-700 px-1.5 py-0.5 rounded-full font-medium">COMP</span>
                                    )}
                                    {b.status === "pending_payment" && (
                                      <span className="ml-1 text-xs bg-orange-50 text-orange-700 px-1.5 py-0.5 rounded-full font-medium">Awaiting payment</span>
                                    )}
                                  </span>
                                )) : <span className="text-gray-400">Open</span>}
                              </span>
                              {booked.filter((b) => b.status === "pending_payment").map((b) => (
                                <button key={b.id}
                                  onClick={() => markWeekPaid(b.id)}
                                  disabled={markPaidId === b.id}
                                  title="Money received offline? Record it as paid: places the ad and sends confirmations."
                                  className="shrink-0 text-xs px-2 py-1 border border-gray-200 text-gray-600 rounded-lg hover:bg-gray-100 disabled:opacity-50">
                                  {markPaidId === b.id ? "Saving..." : "Mark paid"}
                                </button>
                              ))}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {/* Per-issue standard-slot override (soft cap) */}
              <section className="bg-white rounded-xl border border-gray-200 p-4">
                <h2 className="text-lg font-semibold text-gray-900 mb-1">Issue controls</h2>
                <p className="text-xs text-gray-500 mb-3">
                  Standard slots are a soft cap (2 per issue). Raise the limit for a date to run extra standard ads that issue.
                  Filling slots with house or free content needs no change here. Set below 2 to clear an override.
                </p>
                <div className="flex items-end gap-3 flex-wrap">
                  <label className="text-xs text-gray-600">Issue date
                    <input type="date" value={slotDate} onChange={(e) => setSlotDate(e.target.value)}
                      className="mt-1 block border border-gray-300 rounded-lg px-2 py-1.5 text-sm" />
                  </label>
                  <label className="text-xs text-gray-600">Max standard ads
                    <input type="number" min={0} max={10} value={slotCount} onChange={(e) => setSlotCount(e.target.value)}
                      className="mt-1 block w-24 border border-gray-300 rounded-lg px-2 py-1.5 text-sm" />
                  </label>
                  <button onClick={saveSlotOverride} disabled={slotSaving}
                    className="px-4 py-2 text-sm font-medium bg-green-700 text-white rounded-lg hover:bg-green-800 disabled:opacity-50">
                    {slotSaving ? "Saving..." : "Save"}
                  </button>
                  {slotMsg && <span className="text-sm text-gray-600">{slotMsg}</span>}
                </div>
              </section>
            </div>
          )}

          {tab === "spotlights" && (
            <div className="space-y-3">
              <div className="bg-white rounded-xl border border-gray-200 p-4">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div>
                    <h2 className="text-lg font-semibold text-gray-900">Add a business</h2>
                    <p className="text-xs text-gray-500">
                      Creates the same free Community Partner listing as the public signup page, in the
                      workspace you are switched to{workspaceName ? ` (${workspaceName})` : ""}. Switch workspace first for the other city.
                    </p>
                  </div>
                  <button onClick={() => { setShowAddBusiness((v) => !v); setAddBusinessError(null); }}
                    className="px-4 py-2 bg-green-700 text-white rounded-lg text-sm font-semibold hover:bg-green-800">
                    {showAddBusiness ? "Close" : "+ Add business"}
                  </button>
                </div>
                {addBusinessOk && <p className="mt-3 text-sm text-green-700">{addBusinessOk}</p>}
                {showAddBusiness && (
                  <div className="mt-4 space-y-3">
                    <div className="border border-green-100 bg-green-50 rounded-xl px-4 py-3">
                      <p className="text-sm font-semibold text-gray-900">Website / link * and smart fill</p>
                      <p className="text-xs text-gray-600 mt-0.5 mb-2">
                        Same auto-fill as the public signup: reads their site, AI-polishes the copy, and
                        fills blank fields only. Anything you typed stays. You review before adding.
                      </p>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <UrlInput value={addBusinessForm.website}
                          onChange={(val) => setAddBusinessForm((f) => ({ ...f, website: val }))}
                          placeholder="theirbusiness.com"
                          className="flex-1 px-3 py-1.5 border border-gray-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-green-500" />
                        <button type="button" onClick={runAddBusinessAutofill}
                          disabled={addBusinessFillBusy || addBusinessSubmitting}
                          className="px-4 py-2 bg-green-700 hover:bg-green-800 disabled:opacity-50 text-white rounded-lg font-semibold text-sm">
                          {addBusinessFillBusy ? "Reading their website..." : "Smart fill"}
                        </button>
                      </div>
                      {addBusinessFillError && <p className="text-sm text-red-600 mt-2">{addBusinessFillError}</p>}
                      {addBusinessFillNote && <p className="text-sm text-green-800 mt-2">{addBusinessFillNote}</p>}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1">Business name *</label>
                        <input type="text" value={addBusinessForm.businessName}
                          onChange={(e) => setAddBusinessForm((f) => ({ ...f, businessName: e.target.value }))}
                          className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1">Contact name *</label>
                        <input type="text" value={addBusinessForm.contactName}
                          onChange={(e) => setAddBusinessForm((f) => ({ ...f, contactName: e.target.value }))}
                          className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1">Contact email *</label>
                        <input type="email" value={addBusinessForm.email}
                          onChange={(e) => setAddBusinessForm((f) => ({ ...f, email: e.target.value }))}
                          className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1">Phone (optional)</label>
                        <input type="tel" value={addBusinessForm.phone}
                          onChange={(e) => setAddBusinessForm((f) => ({ ...f, phone: e.target.value }))}
                          className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1">Directory category</label>
                        <select value={addBusinessForm.category}
                          onChange={(e) => setAddBusinessForm((f) => ({ ...f, category: e.target.value }))}
                          className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500 bg-white">
                          <option value="">No category yet</option>
                          {PARTNER_CATEGORIES.map((c) => (
                            <option key={c.slug} value={c.slug}>{c.label}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 mb-1">Description * (300 characters max)</label>
                      <textarea value={addBusinessForm.description} rows={2} maxLength={300}
                        onChange={(e) => setAddBusinessForm((f) => ({ ...f, description: e.target.value }))}
                        className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500 resize-none" />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1">Button label</label>
                        <input type="text" value={addBusinessForm.ctaLabel}
                          onChange={(e) => setAddBusinessForm((f) => ({ ...f, ctaLabel: e.target.value }))}
                          className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1">Logo URL (optional)</label>
                        <UrlInput value={addBusinessForm.logoUrl}
                          onChange={(val) => setAddBusinessForm((f) => ({ ...f, logoUrl: val }))}
                          className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                        <div className="mt-1.5 flex items-center gap-3">
                          <input ref={addBusinessFileRef} type="file" accept="image/*" className="hidden"
                            id="add-business-logo-upload" onChange={handleAddBusinessLogoUpload} />
                          <label htmlFor="add-business-logo-upload"
                            className="text-xs font-semibold text-green-700 underline cursor-pointer">
                            {addBusinessUploading ? "Uploading..." : "Upload a logo instead"}
                          </label>
                          {addBusinessForm.logoUrl && (
                            <img src={addBusinessForm.logoUrl} alt="" className="w-10 h-10 rounded-lg object-contain border border-gray-100" />
                          )}
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1">Status</label>
                        <select value={addBusinessForm.status}
                          onChange={(e) => setAddBusinessForm((f) => ({ ...f, status: e.target.value }))}
                          className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500 bg-white">
                          <option value="active">Active (live in rotation and directory)</option>
                          <option value="pending">Pending (held back until approved)</option>
                        </select>
                      </div>
                      <label className="flex items-end gap-2 pb-1.5 text-sm text-gray-700">
                        <input type="checkbox" checked={addBusinessForm.sendConfirmationEmail}
                          onChange={(e) => setAddBusinessForm((f) => ({ ...f, sendConfirmationEmail: e.target.checked }))}
                          className="h-4 w-4" />
                        Email the business its portal link
                      </label>
                    </div>
                    <div className="border-t border-gray-100 pt-3">
                      <button type="button" onClick={() => setShowAddBusinessRich((v) => !v)}
                        className="text-sm font-semibold text-green-700 underline">
                        {showAddBusinessRich ? "Hide directory page details" : "Directory page details (optional, smart fill lands here)"}
                      </button>
                      {showAddBusinessRich && (
                        <div className="mt-3 space-y-3">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="block text-xs font-semibold text-gray-600 mb-1">Listing URL slug</label>
                              <input type="text" value={addBusinessRich.slug} placeholder="their-business-name"
                                onChange={(e) => setAddBusinessRich((r) => ({ ...r, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-") }))}
                                className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                            </div>
                            <div>
                              <label className="block text-xs font-semibold text-gray-600 mb-1">Public phone</label>
                              <input type="tel" value={addBusinessRich.publicPhone}
                                onChange={(e) => setAddBusinessRich((r) => ({ ...r, publicPhone: e.target.value }))}
                                className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                            </div>
                            <div>
                              <label className="block text-xs font-semibold text-gray-600 mb-1">Address</label>
                              <input type="text" value={addBusinessRich.address}
                                onChange={(e) => setAddBusinessRich((r) => ({ ...r, address: e.target.value }))}
                                className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                            </div>
                            <div>
                              <label className="block text-xs font-semibold text-gray-600 mb-1">Cover photo URL</label>
                              <UrlInput value={addBusinessRich.coverUrl}
                                onChange={(val) => setAddBusinessRich((r) => ({ ...r, coverUrl: val }))}
                                className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                              {addBusinessRich.coverUrl && (
                                <img src={addBusinessRich.coverUrl} alt="" className="mt-1.5 h-20 w-full object-cover rounded-lg border border-gray-100" />
                              )}
                            </div>
                            <div>
                              <label className="block text-xs font-semibold text-gray-600 mb-1">Facebook link</label>
                              <UrlInput value={addBusinessRich.facebookUrl}
                                onChange={(val) => setAddBusinessRich((r) => ({ ...r, facebookUrl: val }))}
                                className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                            </div>
                            <div>
                              <label className="block text-xs font-semibold text-gray-600 mb-1">Instagram link</label>
                              <UrlInput value={addBusinessRich.instagramUrl}
                                onChange={(val) => setAddBusinessRich((r) => ({ ...r, instagramUrl: val }))}
                                className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                            </div>
                            <div>
                              <label className="block text-xs font-semibold text-gray-600 mb-1">Badges (comma separated)</label>
                              <input type="text" value={addBusinessRich.badges} placeholder="family-owned, locally-owned"
                                onChange={(e) => setAddBusinessRich((r) => ({ ...r, badges: e.target.value }))}
                                className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                            </div>
                            <div>
                              <label className="block text-xs font-semibold text-gray-600 mb-1">Current offer</label>
                              <input type="text" value={addBusinessRich.currentOffer}
                                onChange={(e) => setAddBusinessRich((r) => ({ ...r, currentOffer: e.target.value }))}
                                className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                            </div>
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-gray-600 mb-1">Long about</label>
                            <textarea value={addBusinessRich.aboutLong} rows={4} maxLength={4000}
                              onChange={(e) => setAddBusinessRich((r) => ({ ...r, aboutLong: e.target.value }))}
                              className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="block text-xs font-semibold text-gray-600 mb-1">Offerings (one per line)</label>
                              <textarea value={addBusinessRich.offerings} rows={3}
                                onChange={(e) => setAddBusinessRich((r) => ({ ...r, offerings: e.target.value }))}
                                className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                            </div>
                            <div>
                              <label className="block text-xs font-semibold text-gray-600 mb-1">Hours (one per line)</label>
                              <textarea value={addBusinessRich.hours} rows={3} placeholder={"Monday: 9 AM - 5 PM"}
                                onChange={(e) => setAddBusinessRich((r) => ({ ...r, hours: e.target.value }))}
                                className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                    {addBusinessError && <p className="text-sm text-red-600">{addBusinessError}</p>}
                    <p className="text-xs text-gray-400">
                      Same email + business name as an existing listing updates that listing instead of creating a duplicate.
                    </p>
                    <button onClick={submitAddBusiness} disabled={addBusinessSubmitting || addBusinessUploading || addBusinessFillBusy}
                      className="px-4 py-2 bg-green-700 text-white rounded-lg text-sm font-semibold hover:bg-green-800 disabled:opacity-50">
                      {addBusinessSubmitting ? "Adding..." : "Add business"}
                    </button>
                  </div>
                )}
              </div>
              {spotlights.length === 0 && <p className="text-sm text-gray-400">No spotlight listings yet.</p>}
              {spotlights.map((s) => (
                <div key={s.id} className="bg-white rounded-xl border border-gray-200">
                  <div className="p-4 flex items-start gap-4">
                    {s.logoUrl && <img src={s.logoUrl} alt="" className="w-12 h-12 rounded-lg object-contain border border-gray-100 shrink-0" />}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap mb-0.5">
                        <p className="text-sm font-semibold text-gray-800">{s.businessName}</p>
                        <StatusBadge status={s.status} />
                        {s.starred && (
                          <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-amber-100 text-amber-800" title={s.starred.cancelAtPeriodEnd ? `Cancelling — runs to ${s.starred.currentPeriodEnd ? new Date(s.starred.currentPeriodEnd).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "end of paid month"}` : `Renews ${s.starred.currentPeriodEnd ? new Date(s.starred.currentPeriodEnd).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : ""}`}>
                            ★ STARRED{s.starred.source === "free" ? " · FREE" : s.starred.source === "package" ? " · PACKAGE" : ""}{s.starred.status === "past_due" ? " · PAST DUE" : s.starred.cancelAtPeriodEnd ? " · CANCELLING" : ""}
                          </span>
                        )}
                        {s.premium && (
                          <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-amber-100 text-amber-800" title={s.premium.cancelAtPeriodEnd ? `Cancelling — runs to ${s.premium.currentPeriodEnd ? new Date(s.premium.currentPeriodEnd).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "end of paid month"}` : `Renews ${s.premium.currentPeriodEnd ? new Date(s.premium.currentPeriodEnd).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : ""}`}>
                            ◆ PREMIUM{s.premium.source === "free" ? " · FREE" : s.premium.source === "package" ? " · PACKAGE" : ""}{s.premium.status === "past_due" ? " · PAST DUE" : s.premium.cancelAtPeriodEnd ? " · CANCELLING" : ""}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-gray-500 mb-1">{s.description}</p>
                      <p className="text-xs text-gray-400">
                        From: {s.sponsor.contactName} ({s.sponsor.email}) · Shown {s.shownCount}×
                      </p>
                    </div>
                    <button onClick={() => setExpandedId(expandedId === s.id ? null : s.id)} className="text-xs text-gray-400 hover:text-gray-600 shrink-0">
                      {expandedId === s.id ? "Close" : "Manage"}
                    </button>
                  </div>
                  {expandedId === s.id && (
                    <div className="border-t border-gray-100 p-4 bg-gray-50 rounded-b-xl space-y-3">
                      {editingSpotlightId === s.id ? (
                        <div className="space-y-3">
                          <div>
                            <label className="block text-xs font-semibold text-gray-600 mb-1">Business Name</label>
                            <input type="text" value={spotlightForm.businessName}
                              onChange={(e) => setSpotlightForm((f) => ({ ...f, businessName: e.target.value }))}
                              className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-gray-600 mb-1">Logo URL</label>
                            <UrlInput value={spotlightForm.logoUrl}
                              onChange={(val) => setSpotlightForm((f) => ({ ...f, logoUrl: val }))}
                              className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-gray-600 mb-1">Description</label>
                            <textarea value={spotlightForm.description} rows={2} maxLength={300}
                              onChange={(e) => setSpotlightForm((f) => ({ ...f, description: e.target.value }))}
                              className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500 resize-none" />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-gray-600 mb-1">Directory Category</label>
                            <select value={spotlightForm.category}
                              onChange={(e) => setSpotlightForm((f) => ({ ...f, category: e.target.value }))}
                              className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500 bg-white">
                              <option value="">No category yet</option>
                              {PARTNER_CATEGORIES.map((c) => (
                                <option key={c.slug} value={c.slug}>{c.label}</option>
                              ))}
                            </select>
                          </div>
                          <div className="grid grid-cols-2 gap-3">
                            <div>
                              <label className="block text-xs font-semibold text-gray-600 mb-1">Button Label</label>
                              <input type="text" value={spotlightForm.ctaLabel}
                                onChange={(e) => setSpotlightForm((f) => ({ ...f, ctaLabel: e.target.value }))}
                                className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                            </div>
                            <div>
                              <label className="block text-xs font-semibold text-gray-600 mb-1">CTA / Website Link</label>
                              <UrlInput value={spotlightForm.ctaUrl}
                                onChange={(val) => setSpotlightForm((f) => ({ ...f, ctaUrl: val }))}
                                className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                            </div>
                          </div>
                          <div className="flex gap-2">
                            <button onClick={() => saveSpotlightEdit(s.id)}
                              className="px-3 py-1.5 bg-green-700 text-white rounded-lg text-xs font-semibold hover:bg-green-800">
                              Save Changes
                            </button>
                            <button onClick={() => setEditingSpotlightId(null)}
                              className="px-3 py-1.5 border border-gray-200 text-gray-600 rounded-lg text-xs font-semibold hover:bg-gray-100">
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="flex flex-wrap gap-2">
                            {s.status !== "approved" && (
                              <button onClick={() => updateSpotlight(s.id, { status: "approved" })}
                                className="px-3 py-1.5 bg-green-700 text-white rounded-lg text-xs font-semibold hover:bg-green-800">
                                Approve
                              </button>
                            )}
                            {s.status !== "expired" && (
                              <button onClick={() => updateSpotlight(s.id, { status: "expired" })}
                                className="px-3 py-1.5 border border-gray-200 text-gray-600 rounded-lg text-xs font-semibold hover:bg-gray-100">
                                Expire
                              </button>
                            )}
                            <button onClick={() => startEditSpotlight(s)}
                              className="px-3 py-1.5 border border-gray-200 text-gray-600 rounded-lg text-xs font-semibold hover:bg-gray-100">
                              Edit
                            </button>
                            <button onClick={() => setPreviewId(previewId === s.id ? null : s.id)}
                              className="px-3 py-1.5 border border-gray-200 text-gray-600 rounded-lg text-xs font-semibold hover:bg-gray-100">
                              {previewId === s.id ? "Hide Preview" : "Preview"}
                            </button>
                            <WorkspaceAnchor href={s.ctaUrl} target="_blank" rel="noopener noreferrer"
                              className="px-3 py-1.5 border border-gray-200 text-gray-600 rounded-lg text-xs font-semibold hover:bg-gray-100">
                              Visit Site ↗
                            </WorkspaceAnchor>
                            {/* Free-grant toggles: on/off, no dates. Paid or
                                package rows show why the toggle is locked. */}
                            {(!s.starred || s.starred.source === "free") ? (
                              <button onClick={() => toggleFreeGrant(s.id, "starred", !s.starred, s.businessName)}
                                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${s.starred ? "bg-amber-500 text-white border-amber-500 hover:bg-amber-600" : "border-gray-300 text-gray-600 hover:bg-gray-100"}`}
                                title="Free Starred Community Partners, toggled on or off with no end date">
                                Free Starred: {s.starred ? "ON" : "OFF"}
                              </button>
                            ) : (
                              <span className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-gray-200 text-gray-400" title={s.starred.source === "package" ? "Starred is included in this business's package" : "Starred is paid for this business"}>
                                Free Starred: {s.starred.source === "package" ? "in package" : "paid"}
                              </span>
                            )}
                            {(!s.premium || s.premium.source === "free") ? (
                              <button onClick={() => toggleFreeGrant(s.id, "premium", !s.premium, s.businessName)}
                                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${s.premium ? "bg-amber-500 text-white border-amber-500 hover:bg-amber-600" : "border-gray-300 text-gray-600 hover:bg-gray-100"}`}
                                title="Free Premium Directory placement, toggled on or off with no end date">
                                Free Premium: {s.premium ? "ON" : "OFF"}
                              </button>
                            ) : (
                              <span className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-gray-200 text-gray-400" title={s.premium.source === "package" ? "Premium Directory is included in this business's package" : "Premium Directory is paid for this business"}>
                                Free Premium: {s.premium.source === "package" ? "in package" : "paid"}
                              </span>
                            )}
                            {s.starred && s.starred.source !== "free" && !s.starred.cancelAtPeriodEnd && (
                              <button onClick={() => cancelStarred(s.starred!.id)}
                                className="px-3 py-1.5 border border-amber-300 text-amber-800 rounded-lg text-xs font-semibold hover:bg-amber-50">
                                Cancel Starred
                              </button>
                            )}
                            {s.starred?.cancelAtPeriodEnd && (
                              <span className="px-3 py-1.5 text-amber-800 text-xs font-semibold">
                                Cancelling — runs to {s.starred.currentPeriodEnd ? new Date(s.starred.currentPeriodEnd).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "end of paid month"}
                              </span>
                            )}
                            {s.premium && s.premium.source !== "free" && !s.premium.cancelAtPeriodEnd && (
                              <button onClick={() => cancelPremium(s.premium!.id)}
                                className="px-3 py-1.5 border border-amber-300 text-amber-800 rounded-lg text-xs font-semibold hover:bg-amber-50">
                                Cancel Premium
                              </button>
                            )}
                            {s.premium?.cancelAtPeriodEnd && (
                              <span className="px-3 py-1.5 text-amber-800 text-xs font-semibold">
                                Cancelling — runs to {s.premium.currentPeriodEnd ? new Date(s.premium.currentPeriodEnd).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "end of paid month"}
                              </span>
                            )}
                            <button onClick={() => openInvoiceModal({ sponsorId: s.sponsorId, spotlightId: s.id, businessName: s.businessName, email: s.sponsor.email })}
                              className="px-3 py-1.5 border border-green-200 text-green-700 rounded-lg text-xs font-semibold hover:bg-green-50">
                              Send invoice
                            </button>
                            <button onClick={() => deleteSpotlight(s.id)} className="px-3 py-1.5 text-red-500 hover:text-red-700 text-xs font-semibold">
                              Delete
                            </button>
                          </div>
                          <WorkspaceAnchor href={`/sponsor/portal?token=${s.sponsor.magicToken}`} target="_blank" rel="noopener noreferrer"
                            className="text-xs text-green-700 underline">
                            Open sponsor portal ↗
                          </WorkspaceAnchor>
                          {previewId === s.id && (
                            <div className="mt-3">
                              <SponsorPreview data={{ type: "spotlight", businessName: s.businessName, logoUrl: s.logoUrl ?? undefined, description: s.description, ctaLabel: s.ctaLabel, ctaUrl: s.ctaUrl }} />
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* INVOICES */}
          {tab === "invoices" && (
            <div className="space-y-3">
              <p className="text-sm text-gray-500">
                Invoices sent from this panel. Stripe emails each invoice to the business (7 days to pay);
                what they paid for turns on automatically when the invoice is paid. Monthly items keep
                invoicing monthly, like a subscription bought on the site.
              </p>
              {invoices.length === 0 && <p className="text-sm text-gray-400">No invoices sent yet. Use “Send invoice” on a Spotlights or Profiles row.</p>}
              {invoices.map((inv) => (
                <div key={inv.id} className="bg-white rounded-xl border border-gray-200 p-4 flex flex-wrap items-center gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap mb-0.5">
                      <p className="text-sm font-semibold text-gray-800">{inv.sponsor.businessName}</p>
                      <StatusBadge status={inv.status} />
                    </div>
                    <p className="text-xs text-gray-500">
                      {inv.kind === "custom" && inv.title ? inv.title : INVOICE_KIND_LABELS[inv.kind] || inv.kind} · ${(inv.amountCents / 100).toFixed(2)}{inv.kind === "sponsor_week" || inv.kind === "custom" ? "" : "/mo"}
                      {" · "}Sent {new Date(inv.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                      {inv.dueAt && inv.status === "open" ? ` · Due ${new Date(inv.dueAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}` : ""}
                      {inv.paidAt ? ` · Paid ${new Date(inv.paidAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}` : ""}
                    </p>
                    <p className="text-xs text-gray-400">{inv.sponsor.contactName} ({inv.sponsor.email})</p>
                    {inv.kind === "custom" && inv.description && (
                      <p className="text-xs text-gray-400 mt-0.5">{inv.description}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    {inv.hostedInvoiceUrl && (
                      <a href={inv.hostedInvoiceUrl} target="_blank" rel="noopener noreferrer"
                        className="text-xs text-green-700 border border-green-200 rounded-lg px-3 py-1.5 hover:bg-green-50 whitespace-nowrap">
                        View invoice ↗
                      </a>
                    )}
                    {(inv.status === "open" || inv.status === "draft") && (
                      <button onClick={() => cancelInvoice(inv.id)}
                        className="text-xs text-red-500 hover:text-red-700 px-3 py-1.5 whitespace-nowrap font-semibold">
                        Cancel invoice
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* BOOKINGS */}
          {tab === "bookings" && (
            <div className="space-y-3">
              <BookingsCalendar
                bookings={bookings}
                year={calYear}
                month={calMonth}
                onPrev={calPrev}
                onNext={calNext}
                onDateClick={openNewBookingModal}
              />
              {bookings.length === 0 && <p className="text-sm text-gray-400">No ad bookings yet.</p>}
              {bookings.map((b) => (
                <div key={b.id} className="bg-white rounded-xl border border-gray-200">
                  <div className="p-4 flex items-start gap-4">
                    {b.imageUrl && <img src={b.imageUrl} alt="" className="w-16 h-12 rounded-lg object-cover border border-gray-100 shrink-0" />}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap mb-0.5">
                        <p className="text-sm font-semibold text-gray-800">{b.date}</p>
                        <span className="text-xs text-gray-500 capitalize">{b.type === "in_article" ? "Standard" : b.type === "callout" ? "Callout" : "Presenting"}</span>
                        <StatusBadge status={b.status} />
                        {b.type === "callout" && (
                          b.deliveredAt ? (
                            <span className="text-xs bg-green-50 text-green-700 px-1.5 py-0.5 rounded-full font-medium">Ran {b.date} · {b.clicks ?? 0} clicks</span>
                          ) : (
                            <span className="text-xs bg-purple-50 text-purple-700 px-1.5 py-0.5 rounded-full font-medium">Scheduled</span>
                          )
                        )}
                        {b.isComp ? (
                          <span className="text-xs bg-purple-50 text-purple-700 px-1.5 py-0.5 rounded-full font-medium">Comp</span>
                        ) : b.isPaid ? (
                          <span className="text-xs bg-green-50 text-green-700 px-1.5 py-0.5 rounded-full font-medium">Paid</span>
                        ) : (
                          <span className="text-xs bg-orange-50 text-orange-600 px-1.5 py-0.5 rounded-full font-medium">Unpaid</span>
                        )}
                      </div>
                      <p className="text-xs font-medium text-gray-700">{b.headline}</p>
                      <p className="text-xs text-gray-400">{b.sponsor.contactName} ({b.sponsor.email})</p>
                    </div>
                    <button onClick={() => setExpandedId(expandedId === b.id ? null : b.id)} className="text-xs text-gray-400 hover:text-gray-600 shrink-0">
                      {expandedId === b.id ? "Close" : "Manage"}
                    </button>
                  </div>
                  {expandedId === b.id && (
                    <div className="border-t border-gray-100 p-4 bg-gray-50 rounded-b-xl space-y-3">
                      {editingBookingId === b.id ? (
                        <div className="space-y-3">
                          {(() => {
                            const listing = spotlights.find((s) => s.sponsorId === b.sponsorId && s.status === "approved");
                            if (!listing) return null;
                            return (
                              <div className="flex items-center justify-between bg-green-50 border border-green-100 rounded-lg px-3 py-2">
                                <p className="text-xs text-green-700">Community Partners listing available</p>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setBookingForm(f => ({
                                      ...f,
                                      headline: `Visit ${listing.businessName}`,
                                      body: listing.description,
                                      ctaUrl: listing.ctaUrl,
                                      ctaLabel: listing.ctaLabel,
                                      imageUrl: listing.logoUrl || "",
                                    }));
                                    setBookingAutoFilled(true);
                                  }}
                                  className="text-xs font-semibold text-green-700 hover:text-green-800"
                                >
                                  Auto-fill from listing
                                </button>
                              </div>
                            );
                          })()}
                          {bookingAutoFilled && (
                            <p className="text-xs text-green-600">✓ Auto-filled from their Community Partners listing</p>
                          )}
                          <div className="grid grid-cols-2 gap-3">
                            <div>
                              <label className="block text-xs font-semibold text-gray-600 mb-1">Ad Type</label>
                              <select value={bookingForm.type}
                                onChange={(e) => setBookingForm((f) => ({ ...f, type: e.target.value }))}
                                className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500">
                                <option value="in_article">Standard</option>
                                <option value="presenting">Presenting</option>
                    <option value="callout">Callout</option>
                                <option value="callout">Callout</option>
                              </select>
                            </div>
                            <div>
                              <label className="block text-xs font-semibold text-gray-600 mb-1">Newsletter Date</label>
                              <input type="date" value={bookingForm.date}
                                onChange={(e) => setBookingForm((f) => ({ ...f, date: e.target.value }))}
                                className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                            </div>
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-gray-600 mb-1">Ad Image URL</label>
                            <div className="flex gap-2">
                              <UrlInput value={bookingForm.imageUrl}
                                onChange={(val) => setBookingForm((f) => ({ ...f, imageUrl: val }))}
                                className="flex-1 px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                              <input
                                ref={editBookingFileRef}
                                type="file"
                                accept="image/*"
                                className="hidden"
                                id="edit-booking-image-upload"
                                onChange={handleEditBookingImageUpload}
                              />
                              <label
                                htmlFor="edit-booking-image-upload"
                                className={`cursor-pointer flex items-center gap-1.5 px-3 py-1.5 border border-gray-200 rounded-lg text-xs font-medium text-gray-600 hover:bg-gray-50 transition-colors whitespace-nowrap ${editBookingUploading ? "opacity-60 pointer-events-none" : ""}`}
                              >
                                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
                                </svg>
                                {editBookingUploading ? "Uploading…" : "Upload"}
                              </label>
                            </div>
                            {editBookingUploadError && <p className="text-xs text-red-500 mt-1">{editBookingUploadError}</p>}
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-gray-600 mb-1">Headline</label>
                            <input type="text" value={bookingForm.headline}
                              onChange={(e) => setBookingForm((f) => ({ ...f, headline: e.target.value }))}
                              className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-gray-600 mb-1">Body Copy</label>
                            <textarea value={bookingForm.body} rows={4} maxLength={400}
                              onChange={(e) => setBookingForm((f) => ({ ...f, body: e.target.value }))}
                              className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500 resize-none" />
                          </div>
                          <div className="grid grid-cols-2 gap-3">
                            <div>
                              <label className="block text-xs font-semibold text-gray-600 mb-1">CTA Label</label>
                              <input type="text" value={bookingForm.ctaLabel}
                                onChange={(e) => setBookingForm((f) => ({ ...f, ctaLabel: e.target.value }))}
                                className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                            </div>
                            <div>
                              <label className="block text-xs font-semibold text-gray-600 mb-1">CTA Link</label>
                              <UrlInput value={bookingForm.ctaUrl}
                                onChange={(val) => setBookingForm((f) => ({ ...f, ctaUrl: val }))}
                                className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                            </div>
                          </div>
                          {bookingForm.type === "presenting" && (
                            <div>
                              <label className="block text-xs font-semibold text-gray-600 mb-1">Custom Intro Blurb</label>
                              <textarea value={bookingForm.presentingBlurb} rows={2}
                                onChange={(e) => setBookingForm((f) => ({ ...f, presentingBlurb: e.target.value }))}
                                className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500 resize-none" />
                            </div>
                          )}
                          <label className="flex items-center gap-2 text-sm text-gray-700">
                            <input type="checkbox"
                              checked={bookingForm.isComp}
                              onChange={(e) => setBookingForm((f) => ({ ...f, isComp: e.target.checked }))}
                              className="w-4 h-4 accent-green-700" />
                            $0 comp / house placement <span className="text-xs text-gray-400">(marked COMP in admin, renders like a normal ad)</span>
                          </label>
                          <div className="flex gap-2">
                            <button onClick={() => saveBookingEdit(b.id)}
                              className="px-3 py-1.5 bg-green-700 text-white rounded-lg text-xs font-semibold hover:bg-green-800">
                              Save Changes
                            </button>
                            <button onClick={() => setEditingBookingId(null)}
                              className="px-3 py-1.5 border border-gray-200 text-gray-600 rounded-lg text-xs font-semibold hover:bg-gray-100">
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="text-xs text-gray-600 space-y-1">
                            <p><strong>Body:</strong> {b.body}</p>
                            <p><strong>CTA:</strong> <WorkspaceAnchor href={b.ctaUrl} target="_blank" rel="noopener noreferrer" className="text-green-700 underline">{b.ctaUrl}</WorkspaceAnchor></p>
                            {b.presentingBlurb && <p><strong>Custom blurb:</strong> {b.presentingBlurb}</p>}
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {b.status === "pending_review" && (
                              <button onClick={() => updateBooking(b.id, { status: "approved" })}
                                className="px-3 py-1.5 bg-green-700 text-white rounded-lg text-xs font-semibold hover:bg-green-800">
                                Approve
                              </button>
                            )}
                            {b.status === "pending_review" && (
                              <button onClick={() => updateBooking(b.id, { status: "rejected" })}
                                className="px-3 py-1.5 border border-gray-200 text-gray-600 rounded-lg text-xs font-semibold hover:bg-gray-100">
                                Reject
                              </button>
                            )}
                            <button onClick={() => updateBooking(b.id, { isPaid: !b.isPaid })}
                              className="px-3 py-1.5 border border-gray-200 text-gray-600 rounded-lg text-xs font-semibold hover:bg-gray-100">
                              Mark as {b.isPaid ? "Unpaid" : "Paid"}
                            </button>
                            {b.status === "approved" && (
                              <button onClick={() => updateBooking(b.id, { status: "completed" })}
                                className="px-3 py-1.5 border border-gray-200 text-gray-600 rounded-lg text-xs font-semibold hover:bg-gray-100">
                                Mark Complete
                              </button>
                            )}
                            <button onClick={() => startEditBooking(b)}
                              className="px-3 py-1.5 border border-gray-200 text-gray-600 rounded-lg text-xs font-semibold hover:bg-gray-100">
                              Edit
                            </button>
                            <button onClick={() => duplicateBooking(b)}
                              className="px-3 py-1.5 border border-gray-200 text-gray-600 rounded-lg text-xs font-semibold hover:bg-gray-100">
                              Duplicate
                            </button>
                            <button onClick={() => setPreviewId(previewId === b.id ? null : b.id)}
                              className="px-3 py-1.5 border border-gray-200 text-gray-600 rounded-lg text-xs font-semibold hover:bg-gray-100">
                              {previewId === b.id ? "Hide Preview" : "Preview"}
                            </button>
                            {b.type === "callout" && b.status === "approved" && !b.deliveredAt && (
                              <button onClick={() => { if (confirm(`Cancel the ${b.date} callout? It will not run.`)) updateBooking(b.id, { status: "cancelled" }); }}
                                className="px-3 py-1.5 border border-gray-200 text-gray-600 rounded-lg text-xs font-semibold hover:bg-gray-100">
                                Cancel Callout
                              </button>
                            )}
                            <button onClick={() => deleteBooking(b.id)} className="px-3 py-1.5 text-red-500 hover:text-red-700 text-xs font-semibold">
                              Delete
                            </button>
                          </div>
                          {previewId === b.id && (
                            <div className="mt-3">
                              <SponsorPreview data={b.type === "presenting" ? { type: "presenting", businessName: b.sponsor.businessName, imageUrl: b.imageUrl ?? undefined, headline: b.headline, body: b.body, ctaLabel: b.ctaLabel, ctaUrl: b.ctaUrl, presentingBlurb: b.presentingBlurb ?? undefined } : b.type === "callout" ? { type: "callout", businessName: b.sponsor.businessName, imageUrl: b.imageUrl ?? undefined, headline: b.headline, body: b.body, ctaLabel: b.ctaLabel, ctaUrl: b.ctaUrl } : { type: "in_article", businessName: b.sponsor.businessName, imageUrl: b.imageUrl ?? undefined, headline: b.headline, body: b.body, ctaLabel: b.ctaLabel, ctaUrl: b.ctaUrl }} />
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* PROFILES */}
          {tab === "profiles" && (
            <div className="space-y-3">
              <MediaKitTemplatesCard />
              <div className="flex items-center justify-between">
                <p className="text-sm text-gray-500">{profiles.length} sponsor{profiles.length !== 1 ? "s" : ""}</p>
                {profiles.length > 0 && (
                  <button onClick={() => openEmail("bulk")}
                    className="px-3 py-1.5 bg-green-700 text-white rounded-lg text-xs font-semibold hover:bg-green-800">
                    Bulk Email All Sponsors
                  </button>
                )}
              </div>
              {profiles.length === 0 && <p className="text-sm text-gray-400">No sponsors yet.</p>}
              {profiles.map((p) => (
                <div key={p.id} className="bg-white rounded-xl border border-gray-200 p-4 flex flex-wrap items-center gap-4">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-gray-800">{p.businessName}</p>
                    <p className="text-xs text-gray-500">{p.contactName} · {p.email}{p.phone ? ` · ${p.phone}` : ""}</p>
                    {p.personalCell && (
                      <p className="text-xs text-gray-500">
                        Personal cell: {p.personalCell}
                        {p.textingOptInAt
                          ? ` · texting opted in ${new Date(p.textingOptInAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`
                          : " · no texting opt-in"}
                      </p>
                    )}
                    {p.website && <WorkspaceAnchor href={p.website} target="_blank" rel="noopener noreferrer" className="text-xs text-green-700 hover:underline">{p.website}</WorkspaceAnchor>}
                    <div className="flex items-center gap-2 mt-1.5 min-w-0">
                      <span className="text-[11px] text-gray-400 shrink-0">Join page:</span>
                      <span className="text-[11px] text-gray-600 font-mono truncate">{p.joinUrl}</span>
                      <button onClick={() => copyJoinUrl(p)}
                        className="text-[11px] text-green-700 hover:underline shrink-0 font-semibold">
                        {copiedJoinId === p.id ? "Copied ✓" : "Copy"}
                      </button>
                    </div>
                    {p.lastKitSentAt && (
                      <p className="text-[11px] text-gray-400 mt-0.5">
                        Last kit sent {new Date(p.lastKitSentAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    <button onClick={() => openEmail(p)}
                      className="text-xs text-green-700 border border-green-200 rounded-lg px-3 py-1.5 hover:bg-green-50 whitespace-nowrap">
                      Email
                    </button>
                    <button onClick={() => openKit(p)}
                      className="text-xs text-green-700 border border-green-200 rounded-lg px-3 py-1.5 hover:bg-green-50 whitespace-nowrap">
                      Email Kit
                    </button>
                    <button onClick={() => setMediaKitTarget(p)}
                      className="text-xs text-green-700 border border-green-200 rounded-lg px-3 py-1.5 hover:bg-green-50 whitespace-nowrap">
                      Media Kit
                    </button>
                    <a href={workspacePath(`/api/admin/sponsors/profiles/${p.id}/qr`)}
                      className="text-xs text-green-700 border border-green-200 rounded-lg px-3 py-1.5 hover:bg-green-50 whitespace-nowrap">
                      Download QR
                    </a>
                    <WorkspaceAnchor href={p.portalUrl} target="_blank" rel="noopener noreferrer"
                      className="text-xs text-green-700 border border-green-200 rounded-lg px-3 py-1.5 hover:bg-green-50 whitespace-nowrap">
                      Open Portal ↗
                    </WorkspaceAnchor>
                    <button onClick={() => copyUpgradeUrl(p)}
                      className="text-xs text-green-700 border border-green-200 rounded-lg px-3 py-1.5 hover:bg-green-50 whitespace-nowrap">
                      {copiedUpgradeId === p.id ? "Copied ✓" : "Copy upgrade link"}
                    </button>
                    <button onClick={() => openInvoiceModal({ sponsorId: p.id, businessName: p.businessName, email: p.email })}
                      className="text-xs text-green-700 border border-green-200 rounded-lg px-3 py-1.5 hover:bg-green-50 whitespace-nowrap">
                      Send Invoice
                    </button>
                    <button onClick={() => deleteProfile(p)}
                      className="text-xs text-red-500 hover:text-red-700 px-3 py-1.5 whitespace-nowrap font-semibold">
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* SEND INVOICE MODAL */}
          {invoiceTarget !== null && (
            <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={(e) => { if (e.target === e.currentTarget) setInvoiceTarget(null); }}>
              <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6 space-y-4 max-h-[90vh] overflow-y-auto">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-gray-900">Send invoice</h2>
                    <p className="text-xs text-gray-500 mt-0.5">
                      To {invoiceTarget.businessName}{invoiceTarget.email ? ` (${invoiceTarget.email})` : ""}.
                      Stripe emails the invoice; package and monthly items turn on automatically
                      when they pay. A custom invoice is billing only.
                    </p>
                  </div>
                  <button onClick={() => setInvoiceTarget(null)} className="text-gray-400 hover:text-gray-600 text-lg leading-none shrink-0">✕</button>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Item</label>
                  <select
                    value={invoiceForm.kind}
                    onChange={(e) => setInvoiceForm((f) => ({ ...f, kind: e.target.value }))}
                    className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                  >
                    <option value="premium_directory">Premium Directory — $20/mo</option>
                    <option value="starred_board">Starred Community Partners — $40/mo</option>
                    <option value="sponsor_week">7-Issue Featured Campaign — priced per city</option>
                    <option value="package_local_visibility">Local Visibility package — $59/mo, Decatur</option>
                    <option value="package_customer_action">Customer Action package — $149/mo, Decatur</option>
                    <option value="package_presenting_partner">Presenting Partner package — $299/mo, Decatur</option>
                    <option value="custom">Custom invoice — your price and wording</option>
                  </select>
                  {(invoiceForm.kind === "premium_directory" || invoiceForm.kind === "starred_board") && (
                    <p className="text-xs text-gray-400 mt-1">
                      Billed monthly by invoice, like a subscription. Paying the first invoice turns it on.
                    </p>
                  )}
                </div>

                {invoiceForm.kind === "sponsor_week" && (
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1">Campaign start week</label>
                    <select value={invoiceForm.weekStart} onChange={(e) => setInvoiceForm((f) => ({ ...f, weekStart: e.target.value }))}
                      className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500">
                      <option value="">Pick a week…</option>
                      {weekAvail.map((w) => (
                        <option key={w.weekStart} value={w.weekStart}>{formatWeekLabel(w.weekStart)}</option>
                      ))}
                    </select>
                    <p className="text-xs text-gray-400 mt-1">
                      The run is held for this business while the invoice is unpaid. The ad copy starts
                      from their listing; you finalize it before the run goes live.
                    </p>
                  </div>
                )}

                {invoiceForm.kind === "custom" && (
                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 mb-1">Title</label>
                      <input
                        value={invoiceForm.title}
                        onChange={(e) => setInvoiceForm((f) => ({ ...f, title: e.target.value }))}
                        placeholder="Outdoor Living Expo sponsorship"
                        maxLength={200}
                        className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                      />
                      <p className="text-xs text-gray-400 mt-1">The line item on the invoice.</p>
                    </div>
                    <div className="flex gap-3">
                      <div className="flex-1">
                        <label className="block text-xs font-semibold text-gray-600 mb-1">Amount (USD)</label>
                        <input
                          value={invoiceForm.amount}
                          onChange={(e) => setInvoiceForm((f) => ({ ...f, amount: e.target.value }))}
                          placeholder="300.00"
                          inputMode="decimal"
                          className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                        />
                      </div>
                      <div className="w-28">
                        <label className="block text-xs font-semibold text-gray-600 mb-1">Days to pay</label>
                        <input
                          value={invoiceForm.daysUntilDue}
                          onChange={(e) => setInvoiceForm((f) => ({ ...f, daysUntilDue: e.target.value }))}
                          inputMode="numeric"
                          className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 mb-1">Details (optional)</label>
                      <textarea
                        value={invoiceForm.details}
                        onChange={(e) => setInvoiceForm((f) => ({ ...f, details: e.target.value }))}
                        placeholder="What this covers, dates, anything they should see on the invoice."
                        rows={3}
                        maxLength={2000}
                        className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                      />
                      <p className="text-xs text-gray-400 mt-1">
                        Shown on the Stripe invoice. One-time charge, no tax added, nothing turns on
                        automatically when paid. Track it in the Invoices tab.
                      </p>
                    </div>
                  </div>
                )}

                {invoiceError && <p className="text-sm text-red-600">{invoiceError}</p>}
                {invoiceOk && <p className="text-sm text-green-700">{invoiceOk}</p>}

                <div className="flex gap-2">
                  <button onClick={submitInvoice} disabled={invoiceSubmitting}
                    className="px-4 py-2 text-sm font-medium bg-green-700 text-white rounded-lg hover:bg-green-800 disabled:opacity-50">
                    {invoiceSubmitting ? "Sending..." : "Send invoice"}
                  </button>
                  <button onClick={() => setInvoiceTarget(null)}
                    className="px-4 py-2 text-sm font-medium border border-gray-200 text-gray-600 rounded-lg hover:bg-gray-100">
                    Close
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* NEW BOOKING MODAL */}
          {newBookingDate !== null && (
            <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={(e) => { if (e.target === e.currentTarget) closeNewBookingModal(); }}>
              <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg p-6 space-y-4 max-h-[90vh] overflow-y-auto">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-gray-900">New Booking</h2>
                    <p className="text-xs text-gray-500 mt-0.5">{newBookingDate}</p>
                  </div>
                  <button onClick={closeNewBookingModal} className="text-gray-400 hover:text-gray-600 text-lg leading-none shrink-0">✕</button>
                </div>

                {/* Sponsor selector */}
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Select a Sponsor</label>
                  <select
                    value={newBookingForm.profileId}
                    onChange={(e) => {
                      const pid = e.target.value;
                      setNewBookingForm((f) => ({ ...f, profileId: pid, headline: "", body: "", ctaUrl: "", ctaLabel: "", imageUrl: "" }));
                      setNewBookingAutoFilled(false);
                    }}
                    className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                  >
                    <option value="">— choose a sponsor —</option>
                    {profiles.map((p) => (
                      <option key={p.id} value={p.id}>{p.businessName} ({p.contactName})</option>
                    ))}
                  </select>
                </div>

                {/* Autofill from Community Partners listing */}
                {(() => {
                  if (!newBookingForm.profileId) return null;
                  const profile = profiles.find((p) => p.id === newBookingForm.profileId);
                  if (!profile) return null;
                  const listing = spotlights.find((s) => s.sponsorId === profile.id && s.status === "approved");
                  if (!listing) return null;
                  return (
                    <div className="flex items-center justify-between bg-green-50 border border-green-100 rounded-lg px-3 py-2">
                      <p className="text-xs text-green-700">Community Partners listing available</p>
                      <button
                        type="button"
                        onClick={() => {
                          setNewBookingForm((f) => ({
                            ...f,
                            headline: `Visit ${listing.businessName}`,
                            body: listing.description,
                            ctaUrl: listing.ctaUrl,
                            ctaLabel: listing.ctaLabel,
                            imageUrl: listing.logoUrl || "",
                          }));
                          setNewBookingAutoFilled(true);
                        }}
                        className="text-xs font-semibold text-green-700 hover:text-green-800"
                      >
                        Auto-fill from listing
                      </button>
                    </div>
                  );
                })()}
                {newBookingAutoFilled && (
                  <p className="text-xs text-green-600">✓ Auto-filled from their Community Partners listing</p>
                )}

                {/* Ad type */}
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Ad Type</label>
                  <select
                    value={newBookingForm.type}
                    onChange={(e) => setNewBookingForm((f) => ({ ...f, type: e.target.value }))}
                    className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                  >
                    <option value="in_article">Standard</option>
                    <option value="presenting">Presenting</option>
                  </select>
                </div>

                {newBookingForm.type === "callout" && (
                  <p className="text-xs text-purple-700 bg-purple-50 border border-purple-100 rounded-lg px-3 py-2">
                    Callout: standalone card between articles on each date you pick. One callout per issue. Pick all the dates now and it runs on its own each time.
                  </p>
                )}

                {/* Date picker */}
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-2">Newsletter Date(s)</label>
                  <MultiDateCalendar
                    bookingType={newBookingForm.type as "in_article" | "presenting" | "callout"}
                    selectedDates={newBookingDates}
                    onChange={setNewBookingDates}
                  />
                </div>

                {/* Ad image */}
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Ad Image URL</label>
                  <div className="flex gap-2">
                    <UrlInput
                      value={newBookingForm.imageUrl}
                      onChange={(val) => setNewBookingForm((f) => ({ ...f, imageUrl: val }))}
                      className="flex-1 px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                    />
                    <input
                      ref={newBookingFileRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      id="new-booking-image-upload"
                      onChange={handleNewBookingImageUpload}
                    />
                    <label
                      htmlFor="new-booking-image-upload"
                      className={`cursor-pointer flex items-center gap-1.5 px-3 py-1.5 border border-gray-200 rounded-lg text-xs font-medium text-gray-600 hover:bg-gray-50 transition-colors whitespace-nowrap ${newBookingUploading ? "opacity-60 pointer-events-none" : ""}`}
                    >
                      <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
                      </svg>
                      {newBookingUploading ? "Uploading…" : "Upload"}
                    </label>
                  </div>
                  {newBookingUploadError && <p className="text-xs text-red-500 mt-1">{newBookingUploadError}</p>}
                </div>

                {/* Headline */}
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Headline</label>
                  <input
                    type="text"
                    value={newBookingForm.headline}
                    onChange={(e) => setNewBookingForm((f) => ({ ...f, headline: e.target.value }))}
                    className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                  />
                </div>

                {/* Body */}
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Body Copy</label>
                  <textarea
                    value={newBookingForm.body}
                    rows={4}
                    maxLength={400}
                    onChange={(e) => setNewBookingForm((f) => ({ ...f, body: e.target.value }))}
                    className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500 resize-none"
                  />
                </div>

                {/* CTA */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1">CTA Label</label>
                    <input
                      type="text"
                      value={newBookingForm.ctaLabel}
                      onChange={(e) => setNewBookingForm((f) => ({ ...f, ctaLabel: e.target.value }))}
                      className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1">CTA Link</label>
                    <UrlInput
                      value={newBookingForm.ctaUrl}
                      onChange={(val) => setNewBookingForm((f) => ({ ...f, ctaUrl: val }))}
                      className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                    />
                  </div>
                </div>

                {/* Presenting blurb */}
                {newBookingForm.type === "presenting" && (
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1">Custom Intro Blurb</label>
                    <textarea
                      value={newBookingForm.presentingBlurb}
                      rows={2}
                      onChange={(e) => setNewBookingForm((f) => ({ ...f, presentingBlurb: e.target.value }))}
                      className="w-full px-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500 resize-none"
                    />
                  </div>
                )}

                {newBookingError && <p className="text-sm text-red-600">{newBookingError}</p>}

                <label className="flex items-center gap-2 text-sm text-gray-700">
                  <input type="checkbox"
                    checked={(newBookingForm as { isComp?: boolean }).isComp === true}
                    onChange={(e) => setNewBookingForm((f) => ({ ...f, isComp: e.target.checked }))}
                    className="w-4 h-4 accent-green-700" />
                  $0 comp / house placement <span className="text-xs text-gray-400">(marked COMP in admin, renders like a normal ad)</span>
                </label>

                <div className="flex gap-2">
                  <button
                    onClick={submitNewBooking}
                    disabled={newBookingSubmitting || !newBookingForm.profileId || newBookingDates.length === 0 || !newBookingForm.headline || !newBookingForm.body || !newBookingForm.ctaUrl || !newBookingForm.ctaLabel}
                    className="px-4 py-2 bg-green-700 text-white rounded-lg text-sm font-semibold hover:bg-green-800 disabled:opacity-50"
                  >
                    {newBookingSubmitting ? "Creating…" : "Create Booking"}
                  </button>
                  <button onClick={closeNewBookingModal} className="px-4 py-2 border border-gray-200 text-gray-600 rounded-lg text-sm font-semibold hover:bg-gray-50">
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* EMAIL COMPOSE MODAL */}
          {emailTarget !== null && (
            <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg p-6 space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-gray-900">
                      {emailTarget === "bulk"
                        ? `Bulk Email — All Sponsors`
                        : `Email ${(emailTarget as Profile).businessName}`}
                    </h2>
                    {emailTarget !== "bulk" && (
                      <p className="text-xs text-gray-500 mt-0.5">
                        To: {(emailTarget as Profile).contactName} &lt;{(emailTarget as Profile).email}&gt;
                      </p>
                    )}
                    {emailTarget === "bulk" && (() => {
                      const activeProfiles = profiles.filter((p) => p.active);
                      const sendCount = activeProfiles.filter((p) => !bulkExcluded.has(p.id)).length;
                      return (
                        <p className="text-xs text-gray-500 mt-0.5">
                          Sending to <span className="font-semibold text-gray-700">{sendCount}</span> of {activeProfiles.length} active sponsors
                        </p>
                      );
                    })()}
                  </div>
                  <button onClick={closeEmail} className="text-gray-400 hover:text-gray-600 text-lg leading-none shrink-0">✕</button>
                </div>

                {emailTarget === "bulk" && (
                  <>
                    <div>
                      <p className="text-xs font-semibold text-gray-600 mb-2">Recipients — click × to remove</p>
                      <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto p-2 bg-gray-50 border border-gray-200 rounded-lg">
                        {profiles.filter((p) => p.active).map((p) => (
                          <span
                            key={p.id}
                            className={`inline-flex items-center gap-1 text-xs px-2 py-1 rounded-full border transition-colors ${
                              bulkExcluded.has(p.id)
                                ? "line-through bg-gray-100 text-gray-400 border-gray-200"
                                : "bg-white text-gray-700 border-gray-300"
                            }`}
                          >
                            {p.email}
                            {!bulkExcluded.has(p.id) && (
                              <button
                                type="button"
                                onClick={() => setBulkExcluded((s) => new Set(Array.from(s).concat(p.id)))}
                                className="text-gray-400 hover:text-red-500 leading-none ml-0.5"
                                title={`Remove ${p.email}`}
                              >
                                ×
                              </button>
                            )}
                            {bulkExcluded.has(p.id) && (
                              <button
                                type="button"
                                onClick={() => setBulkExcluded((s) => { const n = new Set(s); n.delete(p.id); return n; })}
                                className="text-gray-400 hover:text-green-600 leading-none ml-0.5"
                                title={`Re-add ${p.email}`}
                              >
                                +
                              </button>
                            )}
                          </span>
                        ))}
                      </div>
                    </div>
                    <div className="bg-blue-50 border border-blue-100 rounded-lg p-3 text-xs text-blue-700 space-y-1">
                      <p className="font-semibold">Personalisation placeholders:</p>
                      <p className="font-mono">{"{{BUSINESS_NAME}}"} · {"{{CONTACT_NAME}}"} · {"{{PORTAL_URL}}"}</p>
                    </div>
                  </>
                )}

                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Subject</label>
                  <input
                    type="text"
                    value={emailSubject}
                    onChange={(e) => setEmailSubject(e.target.value)}
                    placeholder="Subject line…"
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Message</label>
                  <textarea
                    rows={10}
                    value={emailBody}
                    onChange={(e) => setEmailBody(e.target.value)}
                    placeholder={"Hi {{CONTACT_NAME}},\n\nYour message here.\n\nThanks,\nChad"}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500 resize-y"
                  />
                  <p className="text-xs text-gray-400 mt-1">Plain text — blank lines become paragraphs, single line breaks are preserved.</p>
                </div>

                {emailResult && (
                  <p className={`text-sm font-medium ${emailResult.ok ? "text-green-600" : "text-red-600"}`}>
                    {emailResult.message}
                  </p>
                )}

                <div className="flex gap-2">
                  <button
                    onClick={sendSponsorEmail}
                    disabled={emailSending || !emailSubject.trim() || !emailBody.trim() || (emailTarget === "bulk" && profiles.filter((p) => p.active && !bulkExcluded.has(p.id)).length === 0)}
                    className="px-4 py-2 bg-green-700 text-white rounded-lg text-sm font-semibold hover:bg-green-800 disabled:opacity-50"
                  >
                    {emailSending
                      ? "Sending…"
                      : emailTarget === "bulk"
                      ? `Send to ${profiles.filter((p) => p.active && !bulkExcluded.has(p.id)).length} Sponsor${profiles.filter((p) => p.active && !bulkExcluded.has(p.id)).length !== 1 ? "s" : ""}`
                      : "Send Email"}
                  </button>
                  <button onClick={closeEmail}
                    className="px-4 py-2 border border-gray-200 text-gray-600 rounded-lg text-sm font-semibold hover:bg-gray-50">
                    {emailResult?.ok ? "Close" : "Cancel"}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* AMP KIT COMPOSE MODAL */}
          {kitTarget !== null && (
            <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg p-6 space-y-4 max-h-[90vh] overflow-y-auto">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-gray-900">
                      Email Kit — {kitTarget.businessName}
                    </h2>
                    <p className="text-xs text-gray-500 mt-0.5">
                      Their flyer, QR code, and graphics, with their join page link.
                    </p>
                  </div>
                  <button onClick={closeKit} className="text-gray-400 hover:text-gray-600 text-lg leading-none shrink-0">✕</button>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">To</label>
                  <input
                    type="email"
                    value={kitTo}
                    onChange={(e) => setKitTo(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Subject</label>
                  <input
                    type="text"
                    value={kitSubject}
                    onChange={(e) => setKitSubject(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Message</label>
                  <textarea
                    rows={12}
                    value={kitBody}
                    onChange={(e) => setKitBody(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500 resize-y"
                  />
                  <p className="text-xs text-gray-400 mt-1">Plain text — blank lines become paragraphs, single line breaks are preserved.</p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">Attachments (flyer, graphics)</label>
                  <input
                    ref={kitFileRef}
                    type="file"
                    multiple
                    accept=".png,.jpg,.jpeg,.pdf,.gif,.webp"
                    onChange={(e) => setKitFiles(Array.from(e.target.files || []))}
                    className="block w-full text-sm text-gray-600 file:mr-3 file:px-3 file:py-1.5 file:border file:border-gray-200 file:rounded-lg file:text-xs file:font-semibold file:bg-gray-50 hover:file:bg-gray-100"
                  />
                  {kitFiles.length > 0 && (
                    <ul className="mt-2 space-y-1">
                      {kitFiles.map((f, i) => (
                        <li key={`${f.name}-${i}`} className="flex items-center justify-between text-xs text-gray-600 bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-1.5">
                          <span className="truncate">{f.name} <span className="text-gray-400">({(f.size / 1024).toFixed(0)} KB)</span></span>
                          <button type="button"
                            onClick={() => setKitFiles((files) => files.filter((_, j) => j !== i))}
                            className="text-gray-400 hover:text-red-500 font-bold ml-2 shrink-0">
                            ×
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {kitFiles.reduce((sum, f) => sum + f.size, 0) > 10 * 1024 * 1024 && (
                    <p className="text-xs text-red-500 mt-1 font-medium">Attachments total over 10 MB — remove a file before sending.</p>
                  )}
                  <p className="text-xs text-gray-400 mt-1">png, jpg, pdf, gif, or webp, up to 10 MB total.</p>
                </div>

                <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={kitAttachQr}
                    onChange={(e) => setKitAttachQr(e.target.checked)}
                    className="w-4 h-4 accent-green-700"
                  />
                  Attach their QR code PNG
                </label>

                {kitResult && (
                  <p className={`text-sm font-medium ${kitResult.ok ? "text-green-600" : "text-red-600"}`}>
                    {kitResult.message}
                  </p>
                )}

                <div className="flex gap-2">
                  <button
                    onClick={sendKit}
                    disabled={kitSending || !kitTo.trim() || !kitSubject.trim() || !kitBody.trim() || kitFiles.reduce((sum, f) => sum + f.size, 0) > 10 * 1024 * 1024}
                    className="px-4 py-2 bg-green-700 text-white rounded-lg text-sm font-semibold hover:bg-green-800 disabled:opacity-50"
                  >
                    {kitSending ? "Sending…" : "Send Kit"}
                  </button>
                  <button onClick={closeKit}
                    className="px-4 py-2 border border-gray-200 text-gray-600 rounded-lg text-sm font-semibold hover:bg-gray-50">
                    {kitResult?.ok ? "Close" : "Cancel"}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* MEDIA KIT MODAL */}
          {mediaKitTarget !== null && (
            <MediaKitModal
              profile={mediaKitTarget}
              workspaceName={workspaceName}
              workspaceArea={workspaceArea}
              onClose={() => setMediaKitTarget(null)}
              onSent={() => { load(); }}
            />
          )}

          {/* PRICING */}
          {tab === "pricing" && (
            <div className="max-w-md space-y-6">
              <p className="text-sm text-gray-500">
                Update the prices displayed on the public <WorkspaceAnchor href="/sponsor" target="_blank" className="text-green-700 underline">/sponsor</WorkspaceAnchor> page.
              </p>

              <div className="bg-white rounded-xl border border-gray-200 p-5 space-y-4">
                {[
                  { key: "sponsorship_price_spotlight", label: "Community Partners", hint: 'e.g. "Free"' },
                  { key: "sponsorship_price_starred", label: "Starred Community Partners", hint: 'e.g. "$40/month"' },
                  { key: "sponsorship_price_premium", label: "Premium Directory Placement", hint: 'e.g. "$20/month"' },
                  { key: "sponsorship_price_in_article", label: "Standard Sponsorship", hint: 'e.g. "$15/day"' },
                  { key: "sponsorship_price_presenting", label: "Presenting Sponsor", hint: 'e.g. "$25/day"' },
                ].map(({ key, label, hint }) => (
                  <div key={key}>
                    <label className="block text-xs font-semibold text-gray-600 mb-1">{label}</label>
                    <input
                      type="text"
                      value={prices[key as keyof typeof prices]}
                      onChange={(e) => setPrices((p) => ({ ...p, [key]: e.target.value }))}
                      placeholder={hint}
                      className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                    />
                    <p className="text-xs text-gray-400 mt-0.5">{hint}</p>
                  </div>
                ))}
              </div>

              <div className="flex items-center gap-3">
                <button
                  onClick={savePrices}
                  disabled={priceSaving}
                  className="bg-green-700 hover:bg-green-800 disabled:opacity-50 text-white text-sm font-semibold px-5 py-2 rounded-lg transition-colors"
                >
                  {priceSaving ? "Saving…" : "Save Prices"}
                </button>
                {priceSaved && <span className="text-sm text-green-600 font-medium">Saved!</span>}
              </div>
            </div>
          )}

          {/* NURTURE EMAILS */}
          {tab === "nurture" && <SponsorNurture />}
        </>
      )}
    </div>
  );
}

export default function AdminSponsorsPage() {
  return (
    <Suspense>
      <AdminSponsorsContent />
    </Suspense>
  );
}
