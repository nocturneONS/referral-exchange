import React, { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  marketplaceGetSession, marketplaceSignIn, marketplaceSignUp, marketplaceSignOut,
  callMarketplaceListOffers, marketplaceListExchanges, marketplaceCreateOffer,
  marketplaceOfferAction, marketplaceExchangeAction, callMarketplaceGetReferral, marketplaceListMyOffers, marketplaceUpdateOffer,
  marketplaceVerifyEmail, callMarketplaceRequestExchange,
} from "./auth.js";
import "./style.css";

const TEST_PROGRAM_ID = "5f17dcd1-f896-4b4d-a9df-c34a46290d0f";
const statusNames = {
  requested: "Oczekuje na akceptację", accepted: "Zaakceptowana",
  in_progress: "W trakcie", completed: "Zakończona", disputed: "Spór",
  cancelled: "Anulowana", reversed: "Cofnięta",
};
const moneylessDate = (value) => value ? new Date(value).toLocaleDateString("pl-PL", { day: "numeric", month: "short", year: "numeric" }) : "—";

function App() {
  const [user, setUser] = useState(null);
  const [mode, setMode] = useState("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [pendingVerification, setPendingVerification] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [offers, setOffers] = useState([]);
  const [exchanges, setExchanges] = useState([]);
  const [myOffers, setMyOffers] = useState([]);
  const [editingOffer, setEditingOffer] = useState(null);
  const [activeTab, setActiveTab] = useState("discover");
  const [query, setQuery] = useState("");
  const [offerForm, setOfferForm] = useState({ title: "", description: "", rewardSummary: "", referralUrl: "", referralCode: "" });
  const [createdOfferId, setCreatedOfferId] = useState("");
  const [revealedReferral, setRevealedReferral] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  async function task(fn, successMessage) {
    setBusy(true); setError(""); setNotice(""); setRevealedReferral(null);
    try {
      const result = await fn();
      if (result && result.ok === false) throw new Error(result.body?.error || result.error || `Operacja nie powiodła się (HTTP ${result.status}).`);
      if (successMessage) setNotice(successMessage);
      return result;
    } catch (e) {
      setError(e?.message || "Wystąpił nieznany błąd.");
      return null;
    } finally { setBusy(false); }
  }

  async function refreshOffers() {
    const result = await callMarketplaceListOffers();
    if (!result.ok) throw new Error(result.body?.error || "Nie udało się pobrać ofert.");
    setOffers(result.body?.data?.offers || []);
  }
  async function refreshMyOffers() {
    const result = await marketplaceListMyOffers();
    if (!result.ok) throw new Error(result.body?.error || "Nie udało się pobrać własnych ofert.");
    setMyOffers(result.body?.data?.offers || []);
  }
  async function refreshExchanges() {
    const result = await marketplaceListExchanges();
    if (!result.ok) throw new Error(result.body?.error || "Nie udało się pobrać wymian.");
    setExchanges(result.body?.data?.exchanges || []);
  }
  useEffect(() => {
    marketplaceGetSession().then(setUser).catch(e => setError(e.message));
    refreshOffers().catch(e => setError(e.message));
  }, []);
  useEffect(() => {
    if (user) { refreshExchanges().catch(e => setError(e.message)); refreshMyOffers().catch(e => setError(e.message)); }
    else { setExchanges([]); setMyOffers([]); }
  }, [user]);

  const filteredOffers = useMemo(() => offers.filter(o =>
    [o.title, o.description, o.programName, o.providerKey, o.ownerHandle]
      .join(" ").toLowerCase().includes(query.toLowerCase())
  ), [offers, query]);

  async function verifyEmail() {
    await task(async () => {
      await marketplaceVerifyEmail(email, otp);
      setPendingVerification(false);
      setOtp("");
      setUser(await marketplaceGetSession());
    }, "Adres e-mail został potwierdzony.");
  }

  async function signIn(e) {
    e.preventDefault();
    await task(async () => { await marketplaceSignIn(email, password); setUser(await marketplaceGetSession()); }, "Zalogowano.");
  }
  async function signUp(e) {
    e.preventDefault();
    await task(async () => {
      await marketplaceSignUp({ email, password, name: displayName });
      setPendingVerification(true);
      setNotice("Konto utworzone. Wpisz kod weryfikacyjny wysłany na adres e-mail.");
    });
  }
  async function createOffer(e) {
    e.preventDefault();
    if (!offerForm.referralUrl.trim() && !offerForm.referralCode.trim()) {
      setError("Dodaj link polecający lub kod referralowy — bez tych danych nie można zapisać oferty.");
      setNotice("");
      return;
    }
    const result = await task(() => marketplaceCreateOffer({ ...offerForm, programId: TEST_PROGRAM_ID }), "Oferta została utworzona jako szkic.");
    if (result?.ok && result.body?.data?.offerId) {
      setCreatedOfferId(result.body.data.offerId);
      setOfferForm({ title: "", description: "", rewardSummary: "", referralUrl: "", referralCode: "" });
    }
  }
  async function publishCreated() {
    const result = await task(() => marketplaceOfferAction(createdOfferId, "publish"), "Oferta została opublikowana.");
    if (result?.ok) { setCreatedOfferId(""); await refreshOffers(); setActiveTab("discover"); }
  }
  async function requestExchange(offerId) {
    const result = await task(() => import("./auth.js").then(m => m.callMarketplaceRequestExchange(offerId)), "Wysłano prośbę o wymianę.");
    if (result?.ok) await refreshExchanges();
  }
  async function saveOfferEdit(e) {
    e.preventDefault();
    if (!editingOffer) return;
    const result = await task(() => marketplaceUpdateOffer(editingOffer.offerId, {
      title: editingOffer.title, description: editingOffer.description,
      rewardSummary: editingOffer.rewardSummary,
    }), "Zmiany oferty zapisane.");
    if (result?.ok) { setEditingOffer(null); await refreshMyOffers(); await refreshOffers(); }
  }
  async function manageOffer(offerId, action) {
    const result = await task(() => marketplaceOfferAction(offerId, action), action === "pause" ? "Oferta została wstrzymana." : "Oferta została zamknięta.");
    if (result?.ok) { await refreshMyOffers(); await refreshOffers(); }
  }
  async function exchangeAction(exchangeId, action, label) {
    const result = await task(() => marketplaceExchangeAction(exchangeId, action), label);
    if (result?.ok) await refreshExchanges();
  }
  async function reveal(exchangeId) {
    const result = await task(() => callMarketplaceGetReferral(exchangeId), "Dane referralowe są dostępne tylko w tej sesji.");
    if (result?.ok) setRevealedReferral({ ...(result.body?.data || {}), exchangeId });
  }
  async function signOut() {
    await task(async () => { await marketplaceSignOut(); setUser(null); setActiveTab("discover"); }, "Wylogowano.");
  }

  return <main className="market-shell">
    <header className="market-header">
      <a className="market-brand" href="#"><span className="market-mark">R</span><span><b>REFERRAL EXCHANGE</b><small>COMMUNITY MARKETPLACE</small></span></a>
      <nav className="market-nav">
        <button className={activeTab === "discover" ? "nav-active" : ""} onClick={() => setActiveTab("discover")}>Odkrywaj</button>
        {user && <><button className={activeTab === "create" ? "nav-active" : ""} onClick={() => setActiveTab("create")}>Dodaj ofertę</button><button className={activeTab === "activity" ? "nav-active" : ""} onClick={() => setActiveTab("activity")}>Moje wymiany <span className="nav-count">{exchanges.length}</span></button><button className={activeTab === "my-offers" ? "nav-active" : ""} onClick={() => { setActiveTab("my-offers"); refreshMyOffers().catch(e => setError(e.message)); }}>Moje oferty <span className="nav-count">{myOffers.length}</span></button></>}
      </nav>
      <div className="market-account">{user ? <><span className="account-dot"></span><span>{user.name || user.email}</span><button className="text-button" onClick={signOut} disabled={busy}>Wyloguj</button></> : <button onClick={() => setActiveTab("account")}>Zaloguj się</button>}</div>
    </header>

    <section className="market-hero">
      <div><p className="market-kicker">WYMIENIAJ POLECENIA. BUDUJ ZAUFANIE.</p><h1>Twoje polecenia.<br/><em>Więcej możliwości.</em></h1><p className="market-lead">Znajduj programy poleceń, łącz się z innymi użytkownikami i zarządzaj wymianami w jednym miejscu.</p>
        <div className="hero-actions"><button onClick={() => setActiveTab("discover")}>Przeglądaj oferty <span>↗</span></button>{!user && <button className="button-quiet" onClick={() => setActiveTab("account")}>Dołącz do społeczności</button>}</div>
      </div>
      <div className="hero-art" aria-hidden="true"><div className="orbit orbit-one"></div><div className="orbit orbit-two"></div><div className="orbit-core">R<span>↗</span></div><div className="orbit-node node-a">+</div><div className="orbit-node node-b">↗</div><div className="orbit-node node-c">✓</div></div>
    </section>

    {(notice || error) && <div className={error ? "market-alert alert-error" : "market-alert"}>{error || notice}<button onClick={() => {setError("");setNotice("");}}>×</button></div>}

    <section className="market-content">
      {activeTab === "discover" && <div className="market-section">
        <div className="section-heading"><div><p className="market-kicker">MARKETPLACE</p><h2>Odkrywaj oferty</h2><p>Aktywne propozycje od społeczności.</p></div><button className="outline-button" disabled={busy} onClick={() => task(refreshOffers, "Lista ofert odświeżona.")}>↻ Odśwież</button></div>
        <div className="search-row"><span>⌕</span><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Szukaj programu, oferty lub użytkownika…"/></div>
        {filteredOffers.length ? <div className="offer-grid">{filteredOffers.map(offer => <article className="offer-card" key={offer.offerId}>
          <div className="offer-card-top"><span className="provider-tag">{offer.providerKey}</span><span className="offer-date">{moneylessDate(offer.publishedAt)}</span></div>
          <p className="program-name">{offer.programName}</p><h3>{offer.title}</h3><p className="offer-description">{offer.description || "Brak dodatkowego opisu."}</p>
          {offer.rewardSummary && <div className="reward-box"><small>CO ZYSKUJESZ</small><b>{offer.rewardSummary}</b></div>}
          <div className="offer-card-footer"><span>od <b>@{offer.ownerHandle}</b></span><button disabled={busy || !user} onClick={() => requestExchange(offer.offerId)}>{user ? "Poproś o wymianę →" : "Zaloguj się, aby dołączyć"}</button></div>
        </article>)}</div> : <div className="empty-state"><span>⌕</span><h3>Nie znaleziono ofert</h3><p>Spróbuj zmienić wyszukiwaną frazę lub odśwież listę.</p></div>}
      </div>}

      {activeTab === "account" && <div className="auth-layout"><div><p className="market-kicker">TWOJE KONTO</p><h2>{mode === "signin" ? "Witaj ponownie." : "Dołącz do wymiany."}</h2><p>Zaloguj się, aby publikować oferty i zarządzać swoimi wymianami.</p></div><form className="market-form auth-card" onSubmit={mode === "signin" ? signIn : signUp}>
        <div className="form-tabs"><button type="button" className={mode === "signin" ? "selected" : ""} onClick={() => setMode("signin")}>Logowanie</button><button type="button" className={mode === "signup" ? "selected" : ""} onClick={() => setMode("signup")}>Rejestracja</button></div>
        {pendingVerification ? <><label>Kod weryfikacyjny<input required value={otp} onChange={e=>setOtp(e.target.value)} autoComplete="one-time-code" placeholder="Kod z wiadomości e-mail"/></label><button className="form-submit" disabled={busy || otp.trim().length < 4} onClick={verifyEmail}>Potwierdź adres e-mail →</button></> : <>{mode === "signup" && <label>Nazwa wyświetlana<input required minLength="2" maxLength="80" value={displayName} onChange={e=>setDisplayName(e.target.value)} placeholder="Jak mamy Cię nazywać?"/></label>}
        <label>Adres e-mail<input required type="email" autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="ty@przyklad.com"/></label>
        <label>Hasło<input required type="password" minLength="8" autoComplete={mode === "signin" ? "current-password" : "new-password"} value={password} onChange={e=>setPassword(e.target.value)} placeholder="Minimum 8 znaków"/></label>
        <button className="form-submit" disabled={busy}>{busy ? "Chwileczkę…" : mode === "signin" ? "Zaloguj się →" : "Utwórz konto →"}</button>
        <small className="form-note">Środowisko testowe. Używaj unikalnego hasła i nie podawaj prawdziwych danych referralowych.</small></>}
      </form></div>}

      {activeTab === "create" && <div className="create-layout"><div><p className="market-kicker">SPRZEDAWCA</p><h2>Dodaj nową ofertę</h2><p>Opisz program i korzyść. Dane referralowe są szyfrowane po stronie Workera przed zapisaniem w bazie.</p><div className="security-note"><b>Twoje dane są chronione</b><span>Link i kod polecający nie są zapisywane w postaci jawnej.</span></div></div>
        <form className="market-form create-card" onSubmit={createOffer}>
          <label>Tytuł oferty<input required minLength="3" maxLength="120" value={offerForm.title} onChange={e=>setOfferForm({...offerForm,title:e.target.value})} placeholder="Np. Bonus za rejestrację"/></label>
          <label>Opis<textarea maxLength="4000" rows="4" value={offerForm.description} onChange={e=>setOfferForm({...offerForm,description:e.target.value})} placeholder="Wyjaśnij, jak działa program…"/></label>
          <label>Korzyść dla odbiorcy<input maxLength="500" value={offerForm.rewardSummary} onChange={e=>setOfferForm({...offerForm,rewardSummary:e.target.value})} placeholder="Np. 50 zł premii po spełnieniu warunków"/></label>
          <div className="form-divider"><span>DANE REFERRALOWE</span><small>Szyfrowane przed zapisem</small></div>
          <label>Link polecający<input type="url" value={offerForm.referralUrl} onChange={e=>setOfferForm({...offerForm,referralUrl:e.target.value})} placeholder="https://…"/></label>
          <label>Kod polecający<input value={offerForm.referralCode} onChange={e=>setOfferForm({...offerForm,referralCode:e.target.value})} placeholder="Kod (opcjonalnie)"/></label>
          <button className="form-submit" disabled={busy}>{busy ? "Zapisuję…" : "Utwórz szkic oferty →"}</button>
          {createdOfferId && <div className="created-box"><b>Szkic utworzony</b><code>{createdOfferId}</code><button type="button" onClick={publishCreated} disabled={busy}>Opublikuj ofertę</button></div>}
          <small className="form-note">Obecnie dostępny jest testowy program demonstracyjny. Oferta powstaje jako szkic i wymaga osobnej publikacji.</small>
        </form>
      </div>}

      {activeTab === "my-offers" && <div className="market-section">
        <div className="section-heading"><div><p className="market-kicker">PANEL SPRZEDAWCY</p><h2>Moje oferty</h2><p>Edytuj treść, wstrzymuj aktywne oferty lub zamykaj nieaktualne.</p></div><button className="outline-button" disabled={busy} onClick={() => task(refreshMyOffers, "Lista własnych ofert odświeżona.")}>↻ Odśwież</button></div>
        {myOffers.length ? <div className="exchange-list">{myOffers.map(offer => <article className="exchange-card" key={offer.offerId}>
          <div className="exchange-main"><div><span className="exchange-role">{offer.providerKey} · {offer.programName}</span><h3>{offer.title}</h3><p>{offer.rewardSummary || "Bez opisu korzyści"} · aktualizacja {moneylessDate(offer.updatedAt)}</p></div><span className={`exchange-status status-${offer.offerStatus}`}>{({draft:"Szkic",active:"Aktywna",paused:"Wstrzymana",closed:"Zamknięta"})[offer.offerStatus] || offer.offerStatus}</span></div>
          <div className="exchange-actions">
            <button className="outline-button" disabled={busy || offer.offerStatus === "closed"} onClick={() => setEditingOffer({ offerId: offer.offerId, title: offer.title, description: offer.description || "", rewardSummary: offer.rewardSummary || "" })}>Edytuj</button>
            {offer.offerStatus === "active" && <button className="outline-button" disabled={busy} onClick={() => manageOffer(offer.offerId,"pause")}>Wstrzymaj</button>}
            {["draft","paused"].includes(offer.offerStatus) && <button disabled={busy} onClick={() => task(() => marketplaceOfferAction(offer.offerId,"publish"),"Oferta została opublikowana.").then(r => r?.ok && refreshMyOffers())}>Opublikuj</button>}
            {["draft","active","paused"].includes(offer.offerStatus) && <button className="danger-button" disabled={busy} onClick={() => manageOffer(offer.offerId,"close")}>Zamknij</button>}
          </div>
          {editingOffer?.offerId === offer.offerId && <form className="market-form" onSubmit={saveOfferEdit}>
            <label>Tytuł<input required minLength="3" maxLength="120" value={editingOffer.title} onChange={e=>setEditingOffer({...editingOffer,title:e.target.value})}/></label>
            <label>Opis<textarea maxLength="4000" rows="3" value={editingOffer.description} onChange={e=>setEditingOffer({...editingOffer,description:e.target.value})}/></label>
            <label>Korzyść<input maxLength="500" value={editingOffer.rewardSummary} onChange={e=>setEditingOffer({...editingOffer,rewardSummary:e.target.value})}/></label>
            <div className="exchange-actions"><button className="form-submit" disabled={busy}>Zapisz zmiany</button><button type="button" className="outline-button" onClick={()=>setEditingOffer(null)}>Anuluj</button></div>
          </form>}
        </article>)}</div> : <div className="empty-state"><span>＋</span><h3>Nie masz jeszcze ofert</h3><p>Utwórz pierwszą ofertę, aby pojawiła się w tym panelu.</p><button onClick={() => setActiveTab("create")}>Dodaj ofertę</button></div>}
      </div>}

      {activeTab === "activity" && <div className="market-section">
        <div className="section-heading"><div><p className="market-kicker">PANEL UŻYTKOWNIKA</p><h2>Moje wymiany</h2><p>Monitoruj prośby i aktualny status transakcji.</p></div><button className="outline-button" disabled={busy} onClick={() => task(refreshExchanges, "Lista wymian odświeżona.")}>↻ Odśwież</button></div>
        {exchanges.length ? <div className="exchange-list">{exchanges.map(x => <article className="exchange-card" key={x.exchangeId}>
          <div className="exchange-main"><div><span className="exchange-role">{x.role === "owner" ? "TWOJA OFERTA" : "PROŚBA O WYMIANĘ"}</span><h3>{x.offerTitle}</h3><p>{x.role === "owner" ? "Użytkownik" : "Właściciel"} <b>@{x.counterpartyHandle}</b> · {moneylessDate(x.createdAt)}</p></div><span className={`exchange-status status-${x.exchangeStatus}`}>{statusNames[x.exchangeStatus] || x.exchangeStatus}</span></div>
          <div className="exchange-actions">
            {x.role === "owner" && x.exchangeStatus === "requested" && <button disabled={busy} onClick={() => exchangeAction(x.exchangeId,"accept","Wymiana zaakceptowana.")}>Akceptuj</button>}
            {x.role === "requester" && x.exchangeStatus === "accepted" && <button disabled={busy} onClick={() => exchangeAction(x.exchangeId,"start","Wymiana rozpoczęta.")}>Rozpocznij</button>}
            {x.role === "requester" && ["accepted","in_progress","completed"].includes(x.exchangeStatus) && <button className="outline-button" disabled={busy} onClick={() => reveal(x.exchangeId)}>Pokaż referral</button>}
            {x.exchangeStatus === "in_progress" && !(x.role === "owner" ? x.ownerCompletionConfirmed : x.requesterCompletionConfirmed) && <button disabled={busy} onClick={() => exchangeAction(x.exchangeId,"confirm-completion","Potwierdzono wykonanie Twojej części wymiany.")}>Potwierdź zakończenie</button>}
            {["requested","accepted","in_progress"].includes(x.exchangeStatus) && !x.ownerCompletionConfirmed && !x.requesterCompletionConfirmed && <button className="danger-button" disabled={busy} onClick={() => exchangeAction(x.exchangeId,"cancel","Wymiana anulowana.")}>Anuluj</button>}
            {["in_progress","completed"].includes(x.exchangeStatus) && <button className="outline-button" disabled={busy} onClick={() => exchangeAction(x.exchangeId,"dispute","Zgłoszono spór.")}>Zgłoś problem</button>}
          </div>
          {x.exchangeStatus === "in_progress" && <p className="exchange-confirmation-state">Potwierdzenia: sprzedający <b>{x.ownerCompletionConfirmed ? "potwierdził" : "oczekuje"}</b> · kupujący <b>{x.requesterCompletionConfirmed ? "potwierdził" : "oczekuje"}</b>. {x.role === "owner" ? (x.ownerCompletionConfirmed ? "Twoje potwierdzenie zapisano." : "Potwierdź, gdy Twoja część wymiany jest wykonana.") : (x.requesterCompletionConfirmed ? "Twoje potwierdzenie zapisano." : "Potwierdź, gdy otrzymasz referral i wykonasz wymagane czynności.")}</p>}
          {x.exchangeStatus === "completed" && <p className="exchange-confirmation-state">Obie strony potwierdziły realizację wymiany.</p>}
          {revealedReferral && revealedReferral.exchangeId === x.exchangeId && <div className="referral-reveal"><b>Dane referralowe</b>{revealedReferral.referralUrl && <a href={revealedReferral.referralUrl} target="_blank" rel="noreferrer">Otwórz link polecający ↗</a>}{revealedReferral.referralCode && <code>{revealedReferral.referralCode}</code>}</div>}
        </article>)}</div> : <div className="empty-state"><span>↗</span><h3>Nie masz jeszcze wymian</h3><p>Przejdź do odkrywania ofert i wyślij pierwszą prośbę.</p><button onClick={() => setActiveTab("discover")}>Przeglądaj oferty</button></div>}
      </div>}
    </section>
    <footer className="market-footer"><span>REFERRAL EXCHANGE</span><span>Wersja testowa · Dane demonstracyjne</span><span>Bezpieczna wymiana poleceń</span></footer>
  </main>;
}

createRoot(document.getElementById("root")).render(<App />);
