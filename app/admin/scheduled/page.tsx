"use client";
import { workspaceFetch, workspacePath } from "@/lib/workspace-client";
import { useEffect, useState } from "react";
import { centralWallTimeValue } from "@/lib/schedule-time";

interface ScheduledRow {
  id: string;
  workspaceId: string;
  workspaceName: string;
  subject: string;
  payload: {
    subject?: string;
    preheader?: string;
    templateId?: string;
    articleIds?: string[];
    blurb?: string;
    newsletterDate?: string;
  };
  scheduledFor: string;
  scheduledForCentral: string;
  status: string;
  sentNewsletterId: string | null;
  error: string | null;
}

const STATUS_STYLES: Record<string, string> = {
  scheduled: "bg-green-50 text-green-700",
  sending: "bg-amber-50 text-amber-700",
  sent: "bg-gray-100 text-gray-600",
  failed: "bg-red-50 text-red-700",
  cancelled: "bg-gray-100 text-gray-400",
};

export default function ScheduledPage() {
  const [rows, setRows] = useState<ScheduledRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editSubject, setEditSubject] = useState("");
  const [rescheduleLocal, setRescheduleLocal] = useState<Record<string, string>>({});

  async function load() {
    try {
      const res = await workspaceFetch("/api/admin/newsletter/schedule");
      const data = await res.json().catch(() => ({}));
      setRows(Array.isArray(data.scheduled) ? data.scheduled : []);
    } catch {
      setMessage({ ok: false, text: "Could not load scheduled issues." });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function act(id: string, body: Record<string, unknown>) {
    setMessage(null);
    try {
      const res = await workspaceFetch(`/api/admin/newsletter/schedule/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      setMessage({ ok: res.ok, text: data.message || data.error || "Unknown error" });
      if (res.ok) {
        setEditingId(null);
        await load();
      }
    } catch {
      setMessage({ ok: false, text: "Request failed. Reload before trying again." });
    }
  }

  const upcoming = rows.filter((r) => r.status === "scheduled" || r.status === "sending");
  const past = rows.filter((r) => r.status !== "scheduled" && r.status !== "sending");

  function renderRow(row: ScheduledRow) {
    const editable = row.status === "scheduled";
    return (
      <div key={row.id} className="px-5 py-4 border-b border-gray-100 last:border-0">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex-1 min-w-[220px]">
            <p className="text-sm font-semibold text-gray-800">{row.subject}</p>
            <p className="text-xs text-gray-500 mt-0.5">
              {row.workspaceName} · {row.scheduledForCentral} ·{" "}
              {row.payload.articleIds?.length ?? 0} articles
            </p>
            {row.error && <p className="text-xs text-red-600 mt-1">{row.error}</p>}
          </div>
          <span
            className={`px-2.5 py-1 rounded-full text-xs font-semibold capitalize ${STATUS_STYLES[row.status] ?? "bg-gray-100 text-gray-600"}`}
          >
            {row.status}
          </span>
          {editable && (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="datetime-local"
                value={rescheduleLocal[row.id] ?? centralWallTimeValue(new Date(row.scheduledFor))}
                onChange={(e) =>
                  setRescheduleLocal((prev) => ({ ...prev, [row.id]: e.target.value }))
                }
                className="px-2 py-1.5 border border-gray-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-green-500"
                aria-label="New send time (Central)"
              />
              <button
                onClick={() =>
                  act(row.id, {
                    action: "reschedule",
                    scheduledLocal:
                      rescheduleLocal[row.id] ??
                      centralWallTimeValue(new Date(row.scheduledFor)),
                  })
                }
                className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-green-200 text-green-700 hover:bg-green-50"
              >
                Reschedule (CT)
              </button>
              <button
                onClick={() => {
                  setEditingId(editingId === row.id ? null : row.id);
                  setEditSubject(row.subject);
                }}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-gray-200 text-gray-600 hover:bg-gray-50"
              >
                Edit subject
              </button>
              <button
                onClick={() => {
                  if (confirm(`Cancel "${row.subject}" for ${row.workspaceName}? It will not send.`)) {
                    act(row.id, { action: "cancel" });
                  }
                }}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-red-200 text-red-600 hover:bg-red-50"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
        {editable && editingId === row.id && (
          <div className="flex items-center gap-2 mt-3">
            <input
              type="text"
              value={editSubject}
              onChange={(e) => setEditSubject(e.target.value)}
              className="flex-1 px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
            />
            <button
              onClick={() =>
                act(row.id, {
                  action: "edit",
                  payload: { ...row.payload, subject: editSubject },
                })
              }
              className="bg-green-700 hover:bg-green-800 text-white px-4 py-2 rounded-lg text-sm font-semibold"
            >
              Save
            </button>
            <p className="text-xs text-gray-400">
              To change articles or intro, cancel and recompose in{" "}
              <a className="underline" href={workspacePath("/admin/compose")}>
                Compose
              </a>
              .
            </p>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="p-6 max-w-4xl">
      <h1 className="text-xl font-bold text-gray-900">Scheduled Issues</h1>
      <p className="text-sm text-gray-500 mt-1">
        Every city in one place. Issues render fresh at send time (weather, board,
        sponsors), then mail through the same queue as Send now. Times are Central.
      </p>

      {message && (
        <div
          className={`mt-4 px-4 py-3 rounded-lg text-sm font-medium ${
            message.ok ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"
          }`}
        >
          {message.text}
        </div>
      )}

      <h2 className="text-base font-semibold text-gray-700 mt-6 mb-3">Upcoming</h2>
      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        {loading ? (
          <p className="px-5 py-6 text-sm text-gray-400">Loading…</p>
        ) : upcoming.length === 0 ? (
          <p className="px-5 py-6 text-sm text-gray-400">
            Nothing scheduled. Compose an issue and use Schedule Send.
          </p>
        ) : (
          upcoming.map(renderRow)
        )}
      </div>

      {past.length > 0 && (
        <>
          <h2 className="text-base font-semibold text-gray-700 mt-8 mb-3">Past</h2>
          <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
            {past.map(renderRow)}
          </div>
        </>
      )}
    </div>
  );
}
