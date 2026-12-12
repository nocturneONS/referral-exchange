import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { authClient, verifySessionToken, callMarketplaceMeExchanges, callMarketplaceEncryptReferral, callMarketplaceCreateEncryptedTestOffer, callMarketplaceListOffers, callMarketplacePublishOffer, callMarketplaceRequestExchange, callMarketplaceAcceptExchange, callMarketplaceGetReferral } from "./auth.js";
import "./style.css";

function App() {
  const [mode, setMode] = useState("signup");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [otp, setOtp] = useState("");
  const [pendingVerification, setPendingVerification] = useState(false);
  const [session, setSession] = useState(null);
  const [tokenInfo, setTokenInfo] = useState(null);
  const [apiResult, setApiResult] = useState(null);
  const [referralUrl, setReferralUrl] = useState("https://example.com/ref/demo-campaign");
  const [referralCode, setReferralCode] = useState("DEMO-REF-2026");
  const [encryptionResult, setEncryptionResult] = useState(null);
  const [storageResult, setStorageResult] = useState(null);
  const [offerId, setOfferId] = useState("");
  const [exchangeId, setExchangeId] = useState("");
  const [marketplaceResult, setMarketplaceResult] = useState(null);
  const [referralResult, setReferralResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function refreshSession() {
    const result = await authClient.getSession();
    if (result.error) throw new Error(result.error.message || "Nie udało się odczytać sesji.");
    setSession(result.data?.user ?? null);
    return result.data?.user ?? null;
  }

  useEffect(() => {
    refreshSession().catch((e) => setError(e.message));
  }, []);

  async function run(action) {
    setBusy(true);
    setError("");
    setMessage("");
    setTokenInfo(null);
    try {
      await action();
    } catch (e) {
      setError(e?.message || "Wystąpił nieznany błąd.");
    } finally {
      setBusy(false);
    }
  }

  function signUp(event) {
    event.preventDefault();
    return run(async () => {
      const result = await authClient.signUp.email({ email: email.trim(), password, name: name.trim() });
      if (result.error) throw new Error(result.error.message || "Rejestracja nie powiodła się.");
      setPendingVerification(true);
      setMessage("Konto utworzone. Wysłaliśmy kod weryfikacyjny na podany adres e-mail.");
    });
  }

  function verifyEmail(event) {
    event.preventDefault();
    return run(async () => {
      const result = await authClient.emailOtp.verifyEmail({ email: email.trim(), otp: otp.trim() });
      if (result.error) throw new Error(result.error.message || "Kod OTP jest nieprawidłowy lub wygasł.");
      setPendingVerification(false);
      await refreshSession();
      setMessage("Adres e-mail potwierdzony. Możesz się zalogować.");
      setMode("signin");
    });
  }

  function signIn(event) {
    event.preventDefault();
    return run(async () => {
      const result = await authClient.signIn.email({ email: email.trim(), password });
      if (result.error) throw new Error(result.error.message || "Logowanie nie powiodło się.");
      await refreshSession();
      setMessage("Zalogowano. Teraz sprawdźmy JWT.");
    });
  }

  function checkToken() {
    return run(async () => {
      const info = await verifySessionToken();
      setTokenInfo(info);
      setMessage("Podpis JWT i wymagane claims są poprawne. Weryfikacja odbyła się lokalnie w przeglądarce przy użyciu publicznego JWKS Neona.");
    });
  }

  function testMarketplaceApi() {
    return run(async () => {
      const result = await callMarketplaceMeExchanges();
      setApiResult(result);
      if (result.ok) {
        setMessage("Worker zaakceptował JWT Neon Auth i zwrócił dane konta.");
      } else {
        setError(`Worker odrzucił żądanie (HTTP ${result.status}). Szczegóły poniżej.`);
      }
    });
  }

  function testReferralEncryption() {
    return run(async () => {
      const result = await callMarketplaceEncryptReferral({ referralUrl: referralUrl.trim(), referralCode: referralCode.trim() });
      setEncryptionResult(result);
      if (result.ok) setMessage("Worker zaszyfrował dane testowe. Panel pokazuje wyłącznie metadane ciphertextu — nie jego treść.");
      else setError(`Worker odrzucił szyfrowanie (HTTP ${result.status}).`);
    });
  }

  function testEncryptedOfferStorage() {
    return run(async () => {
      const result = await callMarketplaceCreateEncryptedTestOffer({
        referralUrl: referralUrl.trim(), referralCode: referralCode.trim(),
      });
      setStorageResult(result);
      if (result.ok) setMessage("Testowa oferta została utworzona. Worker otrzymał ciphertext, a nie jawny URL ani kod.");
      else setError(`Nie udało się utworzyć oferty (szyfrowanie HTTP ${result.encryptionStatus}, zapis HTTP ${result.createStatus ?? "—"}).`);
    });
  }

  function runMarketplace(action) {
    return run(async () => {
      const result = await action();
      setMarketplaceResult(result);
      if (!result.ok) throw new Error(`Operacja marketplace nie powiodła się (HTTP ${result.status}): ${result.body?.error || "brak szczegółów"}`);
      const id = result.body?.data?.offerId || result.body?.data?.exchangeId;
      if (id) {
        if (result.body?.data?.offerId) setOfferId(id);
        if (result.body?.data?.exchangeId) setExchangeId(id);
      }
      setMessage(`Operacja zakończona poprawnie (HTTP ${result.status}).`);
    });
  }

  function listOffers() {
    return runMarketplace(() => callMarketplaceListOffers());
  }
  function publishOffer() {
    return runMarketplace(() => callMarketplacePublishOffer(offerId.trim()));
  }
  function requestExchange() {
    return runMarketplace(() => callMarketplaceRequestExchange(offerId.trim()));
  }
  function acceptExchange() {
    return runMarketplace(() => callMarketplaceAcceptExchange(exchangeId.trim()));
  }
  function revealReferral() {
    setReferralResult(null);
    return run(async () => {
      const result = await callMarketplaceGetReferral(exchangeId.trim());
      setMarketplaceResult(result);
      if (!result.ok) throw new Error(`Pobranie referralowego dostępu nie powiodło się (HTTP ${result.status}): ${result.body?.error || "brak szczegółów"}`);
      setReferralResult(result.body?.data ?? {});
      setMessage("Referral został odszyfrowany i zwrócony zalogowanemu requesterowi.");
    });
  }

  function signOut() {
    return run(async () => {
      const result = await authClient.signOut();
      if (result.error) throw new Error(result.error.message || "Wylogowanie nie powiodło się.");
      setSession(null);
      setTokenInfo(null);
      setReferralResult(null);
      setMarketplaceResult(null);
      setMessage("Wylogowano.");
    });
  }

  return (
    <main className="shell">
      <header className="top">
        <div className="brand"><span className="mark">RE</span><div><strong>REFERRAL EXCHANGE</strong><small>AUTH SMOKE TEST</small></div></div>
        <span className="env">TEST ENVIRONMENT</span>
      </header>

      <section className="intro">
        <p className="eyebrow">NEON MANAGED BETTER AUTH</p>
        <h1>Sprawdźmy logowanie,<br /><em>zanim ruszymy dalej.</em></h1>
        <p className="lead">Tymczasowy panel do weryfikacji rejestracji, kodu e-mail OTP, sesji i podpisu JWT w testowym projekcie Neon.</p>
      </section>

      <section className="notice">
        <strong>To jest środowisko testowe.</strong>
        <span>Nie używaj hasła z innych serwisów ani prawdziwych danych referralowych. Panel zawiera kontrolowane operacje marketplace wyłącznie dla syntetycznych testów.</span>
      </section>

      <section className="panel">
        <div className="panel-head"><div><p className="eyebrow">01 / IDENTITY</p><h2>{session ? "Sesja aktywna" : "Konto testowe"}</h2></div><span className={session ? "status good" : "status"}>{session ? "SIGNED IN" : "SIGNED OUT"}</span></div>

        {session ? (
          <div className="session">
            <div><small>ZALOGOWANY UŻYTKOWNIK</small><strong>{session.name || "Referral Exchange member"}</strong><span>{session.email}</span><code>{session.id}</code></div>
            <div className="actions"><button disabled={busy} onClick={checkToken}>Zweryfikuj JWT</button><button disabled={busy} onClick={testMarketplaceApi}>Test API z JWT</button><button className="secondary" disabled={busy} onClick={signOut}>Wyloguj</button></div>
          </div>
        ) : (
          <>
            <div className="tabs"><button className={mode === "signup" ? "tab active" : "tab"} onClick={() => setMode("signup")}>Rejestracja</button><button className={mode === "signin" ? "tab active" : "tab"} onClick={() => setMode("signin")}>Logowanie</button></div>
            {pendingVerification ? (
              <form onSubmit={verifyEmail}>
                <p className="helper">Wpisz kod OTP wysłany na <b>{email}</b>.</p>
                <label>Kod weryfikacyjny<input value={otp} onChange={(e) => setOtp(e.target.value)} inputMode="numeric" autoComplete="one-time-code" required /></label>
                <button disabled={busy || otp.trim().length < 4}>{busy ? "Sprawdzam…" : "Potwierdź e-mail"}</button>
              </form>
            ) : mode === "signup" ? (
              <form onSubmit={signUp}>
                <label>Imię / nazwa wyświetlana<input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" minLength="2" maxLength="80" required /></label>
                <label>Adres e-mail<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required /></label>
                <label>Hasło<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" minLength="8" required /></label>
                <button disabled={busy}>{busy ? "Tworzę konto…" : "Utwórz konto testowe"}</button>
              </form>
            ) : (
              <form onSubmit={signIn}>
                <label>Adres e-mail<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required /></label>
                <label>Hasło<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required /></label>
                <button disabled={busy}>{busy ? "Loguję…" : "Zaloguj się"}</button>
              </form>
            )}
          </>
        )}

        {message && <div className="feedback success">{message}</div>}
        {error && <div className="feedback failure">{error}</div>}
      </section>

      <section className="panel">
        <div className="panel-head"><div><p className="eyebrow">02 / TOKEN VALIDATION</p><h2>Weryfikacja JWT</h2></div><span className={tokenInfo ? "status good" : "status"}>{tokenInfo ? "VERIFIED" : "WAITING"}</span></div>
        <p className="helper">Po zalogowaniu kliknij „Zweryfikuj JWT”. Sprawdzimy podpis EdDSA przez JWKS Neona, issuer, audience, exp, iat, wiek tokenu i typ JWT. Surowy token nie będzie wyświetlany ani zapisywany przez ten panel.</p>
        {tokenInfo && <dl className="claims">{Object.entries(tokenInfo).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value ?? "—"}</dd></div>)}</dl>}
      </section>

      <section className="panel">
        <div className="panel-head"><div><p className="eyebrow">03 / WORKER AUTHENTICATION</p><h2>Test chronionego API</h2></div><span className={apiResult?.ok ? "status good" : "status"}>{apiResult ? `HTTP ${apiResult.status}` : "WAITING"}</span></div>
        <p className="helper">Przycisk „Test API z JWT” pobiera krótkotrwały token bezpośrednio z Neon SDK i wywołuje GET /v1/me/exchanges. Token jest używany wyłącznie w nagłówku żądania — nie jest wyświetlany, logowany ani wysyłany do ChatGPT.</p>
        {apiResult && <dl className="claims"><div><dt>HTTP status</dt><dd>{apiResult.status}</dd></div><div><dt>Wynik</dt><dd>{apiResult.ok ? "Uwierzytelnienie zaakceptowane" : "Żądanie odrzucone"}</dd></div><div><dt>Odpowiedź API</dt><dd><pre>{JSON.stringify(apiResult.body, null, 2)}</pre></dd></div></dl>}
      </section>

      <section className="panel">
        <div className="panel-head"><div><p className="eyebrow">04 / REFERRAL ENCRYPTION</p><h2>Test szyfrowania referralów</h2></div><span className={encryptionResult?.ok ? "status good" : "status"}>{encryptionResult ? `HTTP ${encryptionResult.status}` : "WAITING"}</span></div>
        <p className="helper">Użyj syntetycznych danych testowych. Przeglądarka pobierze krótkotrwały JWT z Neon SDK i wyśle dane bezpośrednio do Workera. Wynik nie ujawni plaintextu ani pełnego ciphertextu.</p>
        <div className="encryption-form">
          <label>Przykładowy URL referralowy<input type="url" value={referralUrl} onChange={(e) => setReferralUrl(e.target.value)} maxLength="4096" placeholder="https://example.com/ref/demo" /></label>
          <label>Przykładowy kod referralowy<input value={referralCode} onChange={(e) => setReferralCode(e.target.value)} maxLength="512" placeholder="DEMO-REF-2026" /></label>
          <button disabled={busy || (!referralUrl.trim() && !referralCode.trim())} onClick={testReferralEncryption}>{busy ? "Szyfruję…" : "Testuj szyfrowanie"}</button>
        </div>
        {encryptionResult && <dl className="claims">
          <div><dt>HTTP status</dt><dd>{encryptionResult.status}</dd></div>
          <div><dt>Wynik</dt><dd>{encryptionResult.ok ? "Szyfrowanie zakończone" : "Żądanie odrzucone"}</dd></div>
          {encryptionResult.ok && <>
            <div><dt>encryptionKeyRef</dt><dd>{encryptionResult.encryptionKeyRef || "—"}</dd></div>
            <div><dt>URL ciphertext</dt><dd>{encryptionResult.referralUrlCiphertextPresent ? `Obecny · ${encryptionResult.referralUrlCiphertextLength} znaków` : "Brak"}</dd></div>
            <div><dt>Code ciphertext</dt><dd>{encryptionResult.referralCodeCiphertextPresent ? `Obecny · ${encryptionResult.referralCodeCiphertextLength} znaków` : "Brak"}</dd></div>
          </>}
        </dl>}
      </section>

      <section className="panel">
        <div className="panel-head"><div><p className="eyebrow">05 / ENCRYPTED STORAGE</p><h2>Zapisz testową ofertę</h2></div><span className={storageResult?.ok ? "status good" : "status"}>{storageResult ? `HTTP ${storageResult.createStatus}` : "WAITING"}</span></div>
        <p className="helper">To utworzy jedną syntetyczną ofertę w izolowanej bazie E2E. Dane referralowe zostaną najpierw zaszyfrowane w Workerze; do endpointu ofert trafi wyłącznie ciphertext. Nie używaj prawdziwych danych.</p>
        <button disabled={busy || (!referralUrl.trim() && !referralCode.trim())} onClick={testEncryptedOfferStorage}>{busy ? "Zapisuję…" : "Utwórz testową ofertę (E2E)"}</button>
        {storageResult && <dl className="claims">
          <div><dt>HTTP szyfrowania</dt><dd>{storageResult.encryptionStatus}</dd></div>
          <div><dt>HTTP zapisu</dt><dd>{storageResult.createStatus ?? "Nie wykonano"}</dd></div>
          <div><dt>Wynik</dt><dd>{storageResult.ok ? "Oferta utworzona" : "Zapis nie powiódł się"}</dd></div>
          {storageResult.offerId && <div><dt>Offer ID</dt><dd>{storageResult.offerId}</dd></div>}
          <div><dt>Dane jawne</dt><dd>Nie są wysyłane do endpointu tworzenia oferty ani wyświetlane w wyniku.</dd></div>
        </dl>}
      </section>

      <section className="panel">
        <div className="panel-head"><div><p className="eyebrow">06 / TWO-ACCOUNT MARKETPLACE E2E</p><h2>Test wymiany między kontami</h2></div><span className={marketplaceResult?.ok ? "status good" : "status"}>{marketplaceResult ? `HTTP ${marketplaceResult.status}` : "WAITING"}</span></div>
        <p className="helper">Pełny test wymaga dwóch różnych kont. Konto A: utwórz ofertę w sekcji 05, opublikuj ją tutaj i skopiuj Offer ID. Wyloguj się. Konto B: zaloguj się, odśwież publiczne oferty i zgłoś wymianę. Następnie konto A akceptuje Exchange ID. Na końcu konto B pobiera referral. Każdy krok używa JWT aktualnie zalogowanego użytkownika.</p>
        <div className="encryption-form">
          <label>Offer ID<input value={offerId} onChange={(e) => setOfferId(e.target.value)} placeholder="UUID of test offer" /></label>
          <div className="actions">
            <button disabled={busy || !session} onClick={listOffers}>Pokaż publiczne oferty</button>
            <button disabled={busy || !session || !offerId.trim()} onClick={publishOffer}>Opublikuj ofertę (konto A)</button>
            <button disabled={busy || !session || !offerId.trim()} onClick={requestExchange}>Zgłoś wymianę (konto B)</button>
          </div>
          <label>Exchange ID<input value={exchangeId} onChange={(e) => setExchangeId(e.target.value)} placeholder="UUID of exchange" /></label>
          <div className="actions">
            <button disabled={busy || !session || !exchangeId.trim()} onClick={acceptExchange}>Zaakceptuj (konto A)</button>
            <button disabled={busy || !session || !exchangeId.trim()} onClick={revealReferral}>Pobierz referral (konto B)</button>
          </div>
        </div>
        {marketplaceResult && <dl className="claims"><div><dt>HTTP status</dt><dd>{marketplaceResult.status}</dd></div><div><dt>Odpowiedź API</dt><dd><pre>{JSON.stringify(marketplaceResult.body, null, 2)}</pre></dd></div></dl>}
        {referralResult && <dl className="claims"><div><dt>Referral URL (tylko konto B)</dt><dd>{referralResult.referralUrl || "Brak"}</dd></div><div><dt>Referral code (tylko konto B)</dt><dd>{referralResult.referralCode || "Brak"}</dd></div></dl>}
      </section>

      <footer><span>Referral Exchange · Test-only utility</span><span>Brak publicznego API produkcyjnego</span></footer>
    </main>
  );
}

createRoot(document.getElementById("root")).render(<App />);
