import React, { useEffect, useMemo, useState } from "react";
import { safeExternalHref } from "./safe-url.js";
import {
  directoryListReferrals, directoryGetReferral, directoryCreateReferral, directoryMyReferrals,
  directoryUpdateReferral, directoryReportReferral, directoryAdminQueue, directoryAdminDecision,
  directoryAdminReports, directoryAdminResolveReport,
} from "./auth.js";

const statusLabel = { pending_review: "Weryfikacja", published: "Opublikowany", paused: "Wstrzymany", rejected: "Odrzucony" };

export default function PublicDirectory({ user, providers, adminAccess, busy, runTask, initialSearch = "" }) {
  const [items, setItems] = useState([]);
  const [mine, setMine] = useState([]);
  const [queue, setQueue] = useState([]);
  const [reports, setReports] = useState([]);
  const [search, setSearch] = useState(initialSearch);
  const [country, setCountry] = useState("");
  const [provider, setProvider] = useState("");
  const [category, setCategory] = useState("");
  const [form, setForm] = useState({ providerId: "", marketVariantId: "", title: "", category: "Finanse", description: "", referralUrl: "", referralCode: "" });
  const [reporting, setReporting] = useState(null);
  const [detail, setDetail] = useState(null);
  const [report, setReport] = useState({ reason: "broken_link", details: "" });
  const [moderationNote, setModerationNote] = useState("");
  const [view, setView] = useState("browse");
  const [localError, setLocalError] = useState("");

  const allVariants = useMemo(() => providers.flatMap(p => (p.programs || []).flatMap(program =>
    (program.variants || []).map(v => ({ ...v, providerId: p.providerId, providerName: p.providerName, providerKey: p.providerKey, programId: program.programId, programName: program.programName }))
  )), [providers]);
  const selectedProvider = providers.find(p => p.providerId === form.providerId);
  const variants = allVariants.filter(v => v.providerId === form.providerId);
  async function load() {
    const r = await directoryListReferrals({ q: search, country, provider, category });
    if (!r.ok) throw new Error(r.body?.error || "Nie udało się pobrać katalogu.");
    setItems(r.body?.data?.referrals || []);
  }
  async function loadMine() {
    const r = await directoryMyReferrals();
    if (!r.ok) throw new Error(r.body?.error || "Nie udało się pobrać Twoich poleceń.");
    setMine(r.body?.data?.referrals || []);
  }
  async function loadQueue() {
    const [r, rr] = await Promise.all([directoryAdminQueue(), directoryAdminReports()]);
    if (!r.ok) throw new Error(r.body?.error || "Nie udało się pobrać kolejki moderacji.");
    if (!rr.ok) throw new Error(rr.body?.error || "Nie udało się pobrać zgłoszeń.");
    setQueue(r.body?.data?.referrals || []);
    setReports(rr.body?.data?.reports || []);
  }
  useEffect(() => { setSearch(initialSearch || ""); }, [initialSearch]);
  useEffect(() => { load().catch(e => setLocalError(e.message)); }, [search, country, provider, category, user]);
  useEffect(() => { if (user && view === "mine") loadMine().catch(e => setLocalError(e.message)); }, [user, view]);
  useEffect(() => { if (adminAccess && view === "moderation") loadQueue().catch(e => setLocalError(e.message)); }, [adminAccess, view]);

  async function submit(e) {
    e.preventDefault();
    const result = await runTask(() => directoryCreateReferral({
      providerId: form.providerId, marketVariantId: form.marketVariantId,
      title: form.title, category: form.category, description: form.description, referralUrl: form.referralUrl, referralCode: form.referralCode,
    }), "Polecenie wysłane do moderacji. Po zatwierdzeniu pojawi się publicznie.");
    if (result?.ok) {
      setForm({ providerId: "", marketVariantId: "", title: "", category: "Finanse", description: "", referralUrl: "", referralCode: "" });
      setView("mine"); await loadMine();
    }
  }
  async function openDetail(id) {
    const result = await directoryGetReferral(id);
    if (!result.ok) { setLocalError(result.body?.error || "Nie udało się otworzyć szczegółów."); return; }
    setDetail(result.body?.data?.referral || null);
  }
  async function pause(id, status) {
    const result = await runTask(() => directoryUpdateReferral(id, status), status === "paused" ? "Polecenie zostało wstrzymane." : "Polecenie ponownie wysłane do moderacji.");
    if (result?.ok) await loadMine();
  }
  async function sendReport(e) {
    e.preventDefault();
    const result = await runTask(() => directoryReportReferral({ referralId: reporting, ...report }), "Zgłoszenie przekazane do sprawdzenia.");
    if (result?.ok) { setReporting(null); setReport({ reason: "broken_link", details: "" }); }
  }
  async function decide(id, decision) {
    const result = await runTask(() => directoryAdminDecision(id, decision, moderationNote), decision === "publish" ? "Polecenie opublikowane." : "Polecenie odrzucone.");
    if (result?.ok) await loadQueue();
  }
  async function resolveReport(id, status) {
    const result = await runTask(() => directoryAdminResolveReport(id, status), status === "resolved" ? "Zgłoszenie oznaczone jako rozwiązane." : "Zgłoszenie odrzucone.");
    if (result?.ok) await loadQueue();
  }

  return <div className="directory-shell">
    <div className="directory-heading">
      <div><p className="matrix-kicker">PUBLIC NODE NETWORK // 01</p><h2>Publiczny katalog <em>referralów</em></h2>
      <p>Znajduj aktywne linki polecające bez konieczności wymiany. Każdy nowy wpis przechodzi ręczną weryfikację.</p></div>
      <div className="directory-live"><span></span> DIRECTORY ONLINE</div>
    </div>
    <div className="directory-tabs">
      <button className={view === "browse" ? "selected" : ""} onClick={() => setView("browse")}>⌕ Przeglądaj</button>
      {user && <><button className={view === "add" ? "selected" : ""} onClick={() => setView("add")}>＋ Dodaj polecenie</button><button className={view === "mine" ? "selected" : ""} onClick={() => setView("mine")}>▤ Moje polecenia</button></>}
      {adminAccess && <button className={view === "moderation" ? "selected" : ""} onClick={() => setView("moderation")}>◈ Moderacja <span>{queue.length}</span></button>}
    </div>
    {localError && <p className="directory-error">{localError}</p>}
    {view === "browse" && <>
      <div className="directory-filters">
        <label><span>SEARCH QUERY</span><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Szukaj marki, programu lub kategorii…"/></label>
        <label><span>COUNTRY NODE</span><select value={country} onChange={e=>setCountry(e.target.value)}><option value="">Wszystkie kraje</option>{[...new Set(allVariants.map(v=>v.countryCode))].sort().map(c=><option key={c}>{c}</option>)}</select></label>
        <label><span>CATEGORY</span><select value={category} onChange={e=>setCategory(e.target.value)}><option value="">Wszystkie kategorie</option>{["Finanse","E-commerce","Telekomunikacja","SaaS","Podróże","Gaming","Inne"].map(c=><option key={c}>{c}</option>)}</select></label>
        <label><span>PROVIDER</span><select value={provider} onChange={e=>setProvider(e.target.value)}><option value="">Wszyscy dostawcy</option>{providers.map(p=><option key={p.providerKey} value={p.providerKey}>{p.providerName}</option>)}</select></label>
      </div>
      {items.length ? <div className="directory-grid">{items.map(item=><article className="directory-card" key={item.referralId}>
        <div className="directory-card-top"><span className="directory-node">{item.countryCode} // {item.currency}</span><span className="directory-verified">● VERIFIED</span></div>
        <small>{item.providerName} · {item.category} · {item.locale}</small><h3>{item.title}</h3><p>{item.description || "Brak dodatkowego opisu."}</p>
        {item.referralCode && <div className="directory-code"><span>REFERRAL CODE</span><code>{item.referralCode}</code></div>}
        <div className="directory-card-bottom"><span>◉ {item.viewsCount || 0} views</span>{safeExternalHref(item.referralUrl) && <a href={safeExternalHref(item.referralUrl)} target="_blank" rel="noopener noreferrer">Otwórz referral ↗</a>}</div>
        <button className="directory-detail-button" onClick={()=>openDetail(item.referralId)}>Szczegóły wpisu ↗</button>
        {user ? <button className="directory-report" onClick={()=>setReporting(item.referralId)}>Zgłoś nieaktualny link</button> : <small className="directory-report">Zaloguj się, aby zgłosić wpis</small>}
      </article>)}</div> : <div className="directory-empty"><b>NO MATCHING NODES</b><span>Brak opublikowanych referralów dla tych filtrów.</span></div>}
      {detail && <div className="directory-detail-panel"><button className="directory-detail-close" onClick={()=>setDetail(null)}>×</button><small>{detail.providerName} · {detail.category} · {detail.countryCode}</small><h3>{detail.title}</h3><p>{detail.description || "Brak dodatkowego opisu."}</p>{detail.referralCode && <code>{detail.referralCode}</code>}{safeExternalHref(detail.referralUrl) && <a href={safeExternalHref(detail.referralUrl)} target="_blank" rel="noopener noreferrer">Przejdź do programu poleceń ↗</a>}</div>}
      {reporting && <form className="directory-report-form" onSubmit={sendReport}><b>ZGŁOŚ WPIS</b><select value={report.reason} onChange={e=>setReport({...report,reason:e.target.value})}><option value="broken_link">Link nie działa</option><option value="expired">Program wygasł</option><option value="misleading">Nieprawidłowe informacje</option><option value="abuse">Nadużycie</option><option value="other">Inne</option></select><textarea value={report.details} onChange={e=>setReport({...report,details:e.target.value})} maxLength="1000" placeholder="Dodatkowe informacje…"/><button disabled={busy}>Wyślij zgłoszenie</button><button type="button" className="quiet" onClick={()=>setReporting(null)}>Anuluj</button></form>}
    </>}
    {view === "add" && user && <div className="directory-add-layout">
      <div className="directory-info"><b>CONTRIBUTE TO THE NETWORK</b><h3>Dodaj swoje polecenie</h3><p>Link lub kod będzie publiczny dopiero po zatwierdzeniu. Dane są szyfrowane w bazie.</p><div>01 // Wybierz zatwierdzoną markę i rynek</div><div>02 // Dodaj link lub kod polecający</div><div>03 // Poczekaj na moderację</div></div>
      <form className="directory-form" onSubmit={submit}>
        <label>Dostawca<select required value={form.providerId} onChange={e=>setForm({...form,providerId:e.target.value,marketVariantId:""})}><option value="">Wybierz markę</option>{providers.map(p=><option key={p.providerId} value={p.providerId}>{p.providerName}</option>)}</select></label>
        <label>Wariant rynku<select required value={form.marketVariantId} onChange={e=>setForm({...form,marketVariantId:e.target.value})}><option value="">Wybierz kraj / program</option>{variants.map(v=><option key={v.variantId} value={v.variantId}>{v.programName} · {v.countryCode} · {v.currency}</option>)}</select></label>
        <label>Kategoria<select value={form.category} onChange={e=>setForm({...form,category:e.target.value})}>{["Finanse","E-commerce","Telekomunikacja","SaaS","Podróże","Gaming","Inne"].map(c=><option key={c}>{c}</option>)}</select></label>
        <label>Tytuł<input required minLength="3" maxLength="140" value={form.title} onChange={e=>setForm({...form,title:e.target.value})} placeholder="Np. Bonus za rejestrację"/></label>
        <label>Opis<textarea rows="3" maxLength="2000" value={form.description} onChange={e=>setForm({...form,description:e.target.value})}/></label>
        <label>Link polecający<input type="url" value={form.referralUrl} onChange={e=>setForm({...form,referralUrl:e.target.value})} placeholder="https://…"/></label>
        <label>Kod polecający<input value={form.referralCode} maxLength="512" onChange={e=>setForm({...form,referralCode:e.target.value})}/></label>
        <button disabled={busy || !form.providerId || !form.marketVariantId}>Wyślij do moderacji →</button>
      </form>
    </div>}
    {view === "mine" && user && <div className="directory-own-list">{mine.length ? mine.map(item=><article key={item.referralId}><div><small>{item.providerName} · {item.countryCode}</small><h3>{item.title}</h3><p>{item.viewsCount} wyświetleń</p>{item.moderationNote && <p className="directory-note">{item.moderationNote}</p>}</div><span className={"directory-status state-"+item.status}>{statusLabel[item.status] || item.status}</span><div className="directory-actions">{item.status === "published" && <button onClick={()=>pause(item.referralId,"paused")} disabled={busy}>Wstrzymaj</button>}{["paused","rejected"].includes(item.status) && <button onClick={()=>pause(item.referralId,"pending_review")} disabled={busy}>Wyślij ponownie</button>}</div></article>) : <div className="directory-empty"><b>YOUR DIRECTORY IS EMPTY</b><span>Dodaj pierwszy wpis, aby udostępnić referral społeczności.</span><button onClick={()=>setView("add")}>Dodaj polecenie</button></div>}</div>}
    {view === "moderation" && adminAccess && <div className="directory-own-list"><h3 className="directory-admin-subhead">ZGŁOSZENIA SPOŁECZNOŚCI · {reports.length}</h3>{reports.length ? reports.map(report=><article key={report.reportId}><div><small>{report.providerName} · {report.reason}</small><h3>{report.title}</h3><p>{report.details || "Bez dodatkowego opisu."}</p></div><div className="directory-actions"><button onClick={()=>resolveReport(report.reportId,"resolved")} disabled={busy}>Rozwiązano</button><button className="reject" onClick={()=>resolveReport(report.reportId,"dismissed")} disabled={busy}>Odrzuć zgłoszenie</button></div></article>) : <div className="directory-empty"><b>REPORT QUEUE CLEAR</b><span>Brak otwartych zgłoszeń.</span></div>}<label className="directory-note-field">Notatka moderacji<textarea value={moderationNote} onChange={e=>setModerationNote(e.target.value)} maxLength="1000"/></label>{queue.length ? queue.map(item=><article key={item.referralId}><div><small>{item.providerName} · {item.countryCode}</small><h3>{item.title}</h3><p>{item.description}</p></div><span className="directory-status state-pending_review">Do sprawdzenia</span><div className="directory-actions"><button onClick={()=>decide(item.referralId,"publish")} disabled={busy}>Publikuj</button><button className="reject" onClick={()=>decide(item.referralId,"reject")} disabled={busy}>Odrzuć</button></div></article>) : <div className="directory-empty"><b>QUEUE CLEAR</b><span>Brak wpisów oczekujących na moderację.</span></div>}</div>}
  </div>;
}

// Matrix directory release candidate: public discovery remains separate from exchange offers.
