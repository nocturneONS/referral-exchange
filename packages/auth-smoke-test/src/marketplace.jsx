import React, { useEffect, useMemo, useState } from "react";
import { safeExternalHref } from "./safe-url.js";
import { createRoot } from "react-dom/client";
import {
  marketplaceGetSession, marketplaceSignIn, marketplaceSignUp, marketplaceSignOut,
  callMarketplaceListOffers, marketplaceListExchanges, marketplaceCreateOffer,
  marketplaceOfferAction, marketplaceExchangeAction, callMarketplaceGetReferral, marketplaceListMyOffers, marketplaceUpdateOffer,
  marketplaceVerifyEmail, callMarketplaceRequestExchange,
  marketplaceAdminOverview, marketplaceAdminAccounts, marketplaceAdminAudit,
  marketplaceAdminRiskHistory, marketplaceAdminUpdateConfig, marketplaceAdminReviewAccount,
  marketplaceListProviders, marketplaceSubmitProviderProposal, marketplaceListMyProviderProposals,
  marketplaceAdminProviderProposals, marketplaceAdminDecideProviderProposal,
  marketplaceAdminListLinkRules, marketplaceAdminCreateLinkRule,
  directoryCreateReferral, directoryMyReferrals, directoryUpdateReferral,
  directoryCreateListing, directoryUpdateListing,
} from "./auth.js";
import "./style.css";
import PublicDirectory from "./PublicDirectory.jsx";

const statusNames = {
  requested: "Oczekuje na akceptację", accepted: "Zaakceptowana",
  in_progress: "W trakcie", completed: "Zakończona", disputed: "Spór",
  cancelled: "Anulowana", reversed: "Cofnięta",
};
const moneylessDate = (value) => value ? new Date(value).toLocaleDateString("pl-PL", { day: "numeric", month: "short", year: "numeric" }) : "—";

function App() {
  const [theme, setTheme] = useState(() => {
    try { return localStorage.getItem("referral-exchange-theme") || "dark"; } catch { return "dark"; }
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem("referral-exchange-theme", theme); } catch {}
  }, [theme]);
  const [user, setUser] = useState(null);
  const [mode, setMode] = useState("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [pendingVerification, setPendingVerification] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [offers, setOffers] = useState([]);
  const [providerCatalog, setProviderCatalog] = useState([]);
  const [selectedProviderId, setSelectedProviderId] = useState("");
  const [selectedProgramId, setSelectedProgramId] = useState("");
  const [selectedVariantId, setSelectedVariantId] = useState("");
  const [myProviderProposals, setMyProviderProposals] = useState([]);
  const [adminProviderProposals, setAdminProviderProposals] = useState([]);
  const [linkRules, setLinkRules] = useState([]);
  const [linkRuleForm, setLinkRuleForm] = useState({
    providerId: "", programId: "", allowedHosts: "", allowedPathPrefixes: "/",
    requiredQueryKeys: "code", requiredPathPrefixes: "", allowHostOnly: false,
    allowCodeOnly: false, adminNotes: "",
  });
  const [proposalReviewNote, setProposalReviewNote] = useState("");
  const [providerProposalForm, setProviderProposalForm] = useState({
    providerName: "", providerCategory: "", officialWebsite: "", programName: "",
    countryCode: "PL", locale: "pl-PL", currency: "PLN", rewardType: "cash",
    rewardValue: "", rewardDescription: "", companyDescription: "",
    referralMechanics: "", eligibilityAndConditions: "", termsUrl: "",
    evidenceUrl: "", submitterNote: "",
  });
  const [exchanges, setExchanges] = useState([]);
  const [myOffers, setMyOffers] = useState([]);
  const [myDirectoryReferrals, setMyDirectoryReferrals] = useState([]);
  const [editingOffer, setEditingOffer] = useState(null);
  const [listingEditor, setListingEditor] = useState(null);
  const [activeTab, setActiveTab] = useState("directory");
  const [searchOpen, setSearchOpen] = useState(false);
  const [myReferralFilter, setMyReferralFilter] = useState("all");
  const [myReferralSearch, setMyReferralSearch] = useState("");
  const [myReferralSort, setMyReferralSort] = useState("newest");
  const [globalSearchQuery, setGlobalSearchQuery] = useState("");
  const [searchScope, setSearchScope] = useState("directory");
  const [directorySearchSeed, setDirectorySearchSeed] = useState("");
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [avatarOpen, setAvatarOpen] = useState(false);
  const [createStep, setCreateStep] = useState(1);
  const [createDestination, setCreateDestination] = useState("directory");
  const [createdReferralResult, setCreatedReferralResult] = useState(null);
  const [providerSearch, setProviderSearch] = useState("");
  const [wizardForm, setWizardForm] = useState({ title: "", description: "", rewardSummary: "", referralUrl: "", referralCode: "", category: "Finanse" });
  const [query, setQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("Wszystkie");
  const [offerForm, setOfferForm] = useState({ title: "", description: "", rewardSummary: "", referralUrl: "", referralCode: "" });
  const [createdOfferId, setCreatedOfferId] = useState("");
  const [revealedReferral, setRevealedReferral] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [adminAccess, setAdminAccess] = useState(false);
  const [adminOverview, setAdminOverview] = useState(null);
  const [riskAccounts, setRiskAccounts] = useState([]);
  const [adminAudit, setAdminAudit] = useState([]);
  const [riskFilters, setRiskFilters] = useState({ riskLevel: "elevated", reviewStatus: "unreviewed" });
  const [riskHistory, setRiskHistory] = useState([]);
  const [selectedRiskAccount, setSelectedRiskAccount] = useState(null);
  const [reviewNote, setReviewNote] = useState("");
  const [adminConfig, setAdminConfig] = useState({
    review_accounts_1h: 3, step_up_accounts_1h: 5,
    review_accounts_24h: 5, step_up_accounts_24h: 8,
    review_accounts_7d: 8, step_up_accounts_7d: 12,
  });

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

  async function refreshCatalog() {
    const result = await marketplaceListProviders();
    if (!result.ok) throw new Error(result.body?.error || "Nie udało się pobrać katalogu dostawców.");
    const catalog = result.body?.data?.providers || [];
    setProviderCatalog(catalog);
    if (!selectedProviderId && catalog[0]) {
      setSelectedProviderId(catalog[0].providerId);
      const program = catalog[0].programs?.[0];
      if (program) {
        setSelectedProgramId(program.programId);
        setSelectedVariantId(program.variants?.[0]?.variantId || "");
      }
    }
  }
  async function refreshMyProviderProposals() {
    const result = await marketplaceListMyProviderProposals();
    if (!result.ok) throw new Error(result.body?.error || "Nie udało się pobrać zgłoszeń dostawców.");
    setMyProviderProposals(result.body?.data?.proposals || []);
  }
  async function refreshAdminProviderProposals() {
    const result = await marketplaceAdminProviderProposals();
    if (!result.ok) throw new Error(result.body?.error || "Nie udało się pobrać kolejki dostawców.");
    setAdminProviderProposals(result.body?.data?.proposals || []);
  }
  async function refreshLinkRules() {
    const result = await marketplaceAdminListLinkRules();
    if (!result.ok) throw new Error(result.body?.error || "Nie udało się pobrać reguł linków.");
    setLinkRules(result.body?.data?.rules || []);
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
  async function refreshMyDirectoryReferrals() {
    const result = await directoryMyReferrals();
    if (!result.ok) throw new Error(result.body?.error || "Nie udało się pobrać Twoich poleceń.");
    setMyDirectoryReferrals(result.body?.data?.referrals || []);
  }
  async function refreshExchanges() {
    const result = await marketplaceListExchanges();
    if (!result.ok) throw new Error(result.body?.error || "Nie udało się pobrać wymian.");
    setExchanges(result.body?.data?.exchanges || []);
  }
  useEffect(() => {
    marketplaceGetSession().then(setUser).catch(e => setError(e.message));
    refreshOffers().catch(e => setError(e.message));
    refreshCatalog().catch(e => setError(e.message));
  }, []);
  useEffect(() => {
    refreshOffers().catch(e => setError(e.message));
    if (user) {
      refreshExchanges().catch(e => setError(e.message));
      refreshMyOffers().catch(e => setError(e.message));
      refreshMyDirectoryReferrals().catch(e => setError(e.message));
      refreshMyProviderProposals().catch(e => setError(e.message));
      marketplaceAdminOverview().then(result => {
        if (result.ok) {
          setAdminAccess(true);
          setAdminOverview(result.body?.data || null);
          setAdminConfig(result.body?.data?.config || adminConfig);
          refreshAdminData().catch(e => setError(e.message));
          refreshAdminProviderProposals().catch(e => setError(e.message));
        } else {
          setAdminAccess(false);
        }
      }).catch(() => setAdminAccess(false));
    } else {
      setExchanges([]); setMyOffers([]); setMyDirectoryReferrals([]); setMyProviderProposals([]);
      setAdminAccess(false); setAdminOverview(null); setRiskAccounts([]); setAdminAudit([]);
    }
  }, [user]);

  const providers = useMemo(() => providerCatalog.map(provider => ({
    ...provider,
    activeOffers: offers.filter(offer => offer.providerKey === provider.providerKey).length,
  })), [providerCatalog, offers]);

  const myReferralItems = useMemo(() => {
    const byCanonicalEntry = new Map();
    for (const item of myDirectoryReferrals) {
      const normalized = {
        source: "catalog", id: item.referralId, provider: item.providerName, market: item.countryCode,
        title: item.title, description: item.description || "", status: item.status,
        viewsCount: item.viewsCount || 0, moderationNote: item.moderationNote || "",
        referralEntryId: item.referralEntryId || null,
        validationStatus: item.validationStatus || null, catalogStatus: item.catalogStatus || null,
        listingStatus: item.listingStatus || "not_listed",
        matchingMode: item.matchingMode || "open_to_proposals",
        wantedProviderIds: item.wantedProviderIds || [],
        createdAt: item.createdAt, updatedAt: item.updatedAt,
      };
      const key = normalized.referralEntryId ? "entry:" + normalized.referralEntryId : "catalog:" + item.referralId;
      byCanonicalEntry.set(key, normalized);
    }
    for (const item of myOffers) {
      const key = item.referralEntryId ? "entry:" + item.referralEntryId : "offer:" + item.offerId;
      const existing = byCanonicalEntry.get(key);
      if (existing) {
        existing.exchangeOfferId = item.offerId;
        existing.exchangeStatus = item.offerStatus;
        existing.rewardSummary = existing.rewardSummary || item.rewardSummary || "";
        existing.updatedAt = [existing.updatedAt, item.updatedAt].filter(Boolean).sort().at(-1) || existing.updatedAt;
      } else {
        byCanonicalEntry.set(key, {
          source: "exchange", id: item.offerId, exchangeOfferId: item.offerId,
          referralEntryId: item.referralEntryId || null,
          provider: item.providerKey, market: item.programName,
          title: item.title, description: item.description || "", rewardSummary: item.rewardSummary || "",
          status: item.offerStatus, exchangeStatus: item.offerStatus,
          createdAt: item.createdAt, updatedAt: item.updatedAt, raw: item,
        });
      }
    }
    return [...byCanonicalEntry.values()].sort(
      (a, b) => new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0),
    );
  }, [myDirectoryReferrals, myOffers]);

  const filteredMyReferralItems = useMemo(() => {
    const term = myReferralSearch.trim().toLowerCase();
    return myReferralItems.filter(item => {
      const status = item.source === "catalog" ? item.status : item.status;
      const matchesFilter = myReferralFilter === "all"
        || (myReferralFilter === "catalog" && item.source === "catalog")
        || (myReferralFilter === "exchange" && (item.source === "exchange" || item.listingStatus === "active"))
        || (myReferralFilter === "drafts" && status === "draft");
      const matchesSearch = !term || [item.provider, item.market, item.title, item.description].join(" ").toLowerCase().includes(term);
      return matchesFilter && matchesSearch;
    }).sort((a,b) => myReferralSort === "oldest"
      ? new Date(a.updatedAt || a.createdAt || 0) - new Date(b.updatedAt || b.createdAt || 0)
      : new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0));
  }, [myReferralItems, myReferralFilter, myReferralSearch, myReferralSort]);

  const notificationItems = useMemo(() => exchanges.filter(item =>
    (item.role === "owner" && item.exchangeStatus === "requested") ||
    (item.role === "requester" && item.exchangeStatus === "accepted") ||
    item.exchangeStatus === "disputed"
  ).slice(0, 6), [exchanges]);
  const notificationCount = notificationItems.length;
  const avatarInitial = (user?.name || user?.email || "U").trim().charAt(0).toUpperCase();

  const selectedProvider = providerCatalog.find(provider => provider.providerId === selectedProviderId) || null;
  const availablePrograms = selectedProvider?.programs || [];
  const selectedProgram = availablePrograms.find(program => program.programId === selectedProgramId) || null;
  const availableVariants = selectedProgram?.variants || [];


  const filteredOffers = useMemo(() => offers.filter(o => {
    const haystack = [o.title,o.description,o.programName,o.providerKey,o.ownerHandle,o.category,o.providerCategory].join(" ").toLowerCase();
    const matchesQuery = haystack.includes(query.toLowerCase());
    const categoryTerms = {"Finanse":["bank","finans","konto","inwest","krypto"],"Inwestycje":["inwest","akcj","makler","trading","krypto"],"E-commerce":["sklep","e-commerce","ecommerce","shop","zakup"],"Przelewy":["przelew","transfer","walut","remit","wise"]};
    const terms = categoryTerms[selectedCategory];
    return matchesQuery && (!terms || terms.some(term => haystack.includes(term)));
  }), [offers, query, selectedCategory]);

  async function refreshAdminData(filters = riskFilters) {
    const [overview, accounts, audit] = await Promise.all([
      marketplaceAdminOverview(),
      marketplaceAdminAccounts(filters),
      marketplaceAdminAudit(),
    ]);
    if (!overview.ok) throw new Error(overview.body?.error || "Nie udało się pobrać panelu antyfraudowego.");
    if (!accounts.ok) throw new Error(accounts.body?.error || "Nie udało się pobrać listy ryzyka.");
    if (!audit.ok) throw new Error(audit.body?.error || "Nie udało się pobrać historii administracyjnej.");
    setAdminAccess(true);
    setAdminOverview(overview.body?.data || null);
    setAdminConfig(overview.body?.data?.config || adminConfig);
    setRiskAccounts(accounts.body?.data?.accounts || []);
    setAdminAudit(audit.body?.data?.entries || []);
  }
  async function openRiskHistory(account) {
    setSelectedRiskAccount(account);
    setReviewNote(account.reviewNote || "");
    const result = await marketplaceAdminRiskHistory(account.accountId);
    if (!result.ok) throw new Error(result.body?.error || "Nie udało się pobrać historii ocen.");
    setRiskHistory(result.body?.data?.history || []);
  }
  async function saveAdminConfig(e) {
    e.preventDefault();
    const result = await task(() => marketplaceAdminUpdateConfig(adminConfig), "Progi antyfraudowe zostały zapisane.");
    if (result?.ok) await refreshAdminData();
  }
  async function reviewAccount(accountId, reviewStatus) {
    const result = await task(() => marketplaceAdminReviewAccount(accountId, reviewStatus, reviewNote.trim() || null), "Status sprawy został zaktualizowany.");
    if (result?.ok) await refreshAdminData();
  }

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
    if (!selectedProgramId || !selectedVariantId) {
      setError("Wybierz zatwierdzonego dostawcę, program i wariant rynku.");
      setNotice("");
      return;
    }
    if (!offerForm.referralUrl.trim() && !offerForm.referralCode.trim()) {
      setError("Dodaj link polecający lub kod referralowy — bez tych danych nie można zapisać oferty.");
      setNotice("");
      return;
    }
    const result = await task(() => marketplaceCreateOffer({
      ...offerForm, programId: selectedProgramId, marketVariantId: selectedVariantId,
    }), "Oferta została utworzona jako szkic.");
    if (result?.ok && result.body?.data?.offerId) {
      setCreatedOfferId(result.body.data.offerId);
      setOfferForm({ title: "", description: "", rewardSummary: "", referralUrl: "", referralCode: "" });
    }
  }
  async function submitProviderProposal(e) {
    e.preventDefault();
    const result = await task(() => marketplaceSubmitProviderProposal({
      providerName: providerProposalForm.providerName,
      providerCategory: providerProposalForm.providerCategory,
      officialWebsite: providerProposalForm.officialWebsite,
      programName: providerProposalForm.programName,
      countryMarkets: [{
        countryCode: providerProposalForm.countryCode,
        locale: providerProposalForm.locale,
        currency: providerProposalForm.currency,
        rewardType: providerProposalForm.rewardType,
        rewardValue: providerProposalForm.rewardValue,
        rewardDescription: providerProposalForm.rewardDescription,
      }],
      companyDescription: providerProposalForm.companyDescription,
      referralMechanics: providerProposalForm.referralMechanics,
      eligibilityAndConditions: providerProposalForm.eligibilityAndConditions,
      ...(providerProposalForm.termsUrl ? { termsUrl: providerProposalForm.termsUrl } : {}),
      evidenceUrls: providerProposalForm.evidenceUrl ? [providerProposalForm.evidenceUrl] : [],
      submitterNote: providerProposalForm.submitterNote,
    }), "Propozycja dostawcy została wysłana do ręcznej weryfikacji.");
    if (result?.ok) {
      setProviderProposalForm({
        providerName: "", providerCategory: "", officialWebsite: "", programName: "",
        countryCode: "PL", locale: "pl-PL", currency: "PLN", rewardType: "cash",
        rewardValue: "", rewardDescription: "", companyDescription: "",
        referralMechanics: "", eligibilityAndConditions: "", termsUrl: "",
        evidenceUrl: "", submitterNote: "",
      });
      await refreshMyProviderProposals();
    }
  }
  async function reviewProviderProposal(proposalId, decision) {
    const result = await task(
      () => marketplaceAdminDecideProviderProposal(proposalId, decision, proposalReviewNote.trim()),
      decision === "approve" ? "Dostawca został zatwierdzony i dodany do katalogu." :
        decision === "reject" ? "Propozycja została odrzucona." : "Poproszono o uzupełnienie propozycji."
    );
    if (result?.ok) {
      setProposalReviewNote("");
      await refreshAdminProviderProposals();
      await refreshCatalog();
    }
  }
  async function submitLinkRule(event) {
    event.preventDefault();
    const splitValues = value => value.split(/[,\r\n]+/).map(item => item.trim()).filter(Boolean);
    const result = await task(() => marketplaceAdminCreateLinkRule({
      providerId: linkRuleForm.providerId,
      programId: linkRuleForm.programId,
      allowedHosts: splitValues(linkRuleForm.allowedHosts),
      allowedPathPrefixes: splitValues(linkRuleForm.allowedPathPrefixes),
      requiredQueryKeys: splitValues(linkRuleForm.requiredQueryKeys),
      requiredPathPrefixes: splitValues(linkRuleForm.requiredPathPrefixes),
      allowHostOnly: linkRuleForm.allowHostOnly,
      allowCodeOnly: linkRuleForm.allowCodeOnly,
      adminNotes: linkRuleForm.adminNotes,
    }), "Reguła linków została zatwierdzona. Poprzednia wersja została zachowana w historii.");
    if (result?.ok) {
      await refreshLinkRules();
      setLinkRuleForm(current => ({ ...current, allowedHosts: "", adminNotes: "" }));
    }
  }
    async function publishCreated() {
    const result = await task(() => marketplaceOfferAction(createdOfferId, "publish"), "Oferta została opublikowana.");
    if (result?.ok) { setCreatedOfferId(""); await refreshOffers(); setActiveTab("discover"); }
  }
  async function requestExchange(offerId) {
    const result = await task(() => callMarketplaceRequestExchange(offerId), "Wysłano prośbę o wymianę.");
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
  async function updateDirectoryReferral(referralId, status) {
    const result = await task(
      () => directoryUpdateReferral(referralId, status),
      status === "paused" ? "Polecenie zostało wstrzymane." : "Polecenie ponownie wysłane do weryfikacji."
    );
    if (result?.ok) await refreshMyDirectoryReferrals();
  }
  async function saveExchangeListing(event) {
    event.preventDefault();
    if (!listingEditor) return;
    const { referralEntryId, matchingMode, wantedProviderIds } = listingEditor;
    const result = await task(
      () => directoryCreateListing(referralEntryId, { matchingMode, wantedProviderIds }),
      "Polecenie zostało wystawione na Giełdzie."
    );
    if (result?.ok) {
      setListingEditor(null);
      await refreshMyDirectoryReferrals();
      await refreshMyOffers();
      await refreshOffers();
    }
  }
  async function changeExchangeListing(referralEntryId, status) {
    const result = await task(
      () => directoryUpdateListing(referralEntryId, status),
      status === "paused" ? "Wpis wstrzymany na Giełdzie. Nadal pozostaje w Katalogu i Moich poleceniach."
        : "Wpis zamknięty na Giełdzie. Nadal pozostaje w Katalogu i Moich poleceniach."
    );
    if (result?.ok) {
      await refreshMyDirectoryReferrals();
      await refreshMyOffers();
      await refreshOffers();
    }
  }
  function submitGlobalSearch(event) {
    event.preventDefault();
    const value = globalSearchQuery.trim();
    if (!value) return;
    if (searchScope === "directory") {
      setDirectorySearchSeed(value);
      setActiveTab("directory");
    } else {
      setQuery(value);
      setActiveTab("discover");
    }
    setSearchOpen(false);
    setNotificationsOpen(false);
    setAvatarOpen(false);
  }
  async function exchangeAction(exchangeId, action, label) {
    const result = await task(() => marketplaceExchangeAction(exchangeId, action), label);
    if (result?.ok) await refreshExchanges();
  }
  async function reveal(exchangeId) {
    const result = await task(() => callMarketplaceGetReferral(exchangeId), "Dane referralowe są dostępne tylko w tej sesji.");
    if (result?.ok) setRevealedReferral({ ...(result.body?.data || {}), exchangeId });
  }
  function beginReferralFlow(destination = "directory") {
    if (!user) { setNotice("Zaloguj się lub utwórz konto, aby dodać referral."); setMode("signup"); setActiveTab("account"); return; }
    setCreateDestination(destination); setCreateStep(1); setProviderSearch("");
    setSearchOpen(false); setNotificationsOpen(false); setAvatarOpen(false);
    setActiveTab("wizard");
  }
  async function signOut() {
    await task(async () => {
      await marketplaceSignOut();
      setUser(null);
      setActiveTab("directory");
      setSearchOpen(false); setNotificationsOpen(false); setAvatarOpen(false);
    }, "Wylogowano.");
  }

  return <main className="market-shell" data-theme={theme}>
    <header className="market-header">
      <a className="market-brand" href="#" aria-label="Referral Exchange — strona główna">
        <span className="market-mark" aria-hidden="true"><svg viewBox="0 0 32 32" focusable="false"><path d="M12.2 19.8 9.5 22.5a5.2 5.2 0 0 1-7.3-7.3l6-6a5.2 5.2 0 0 1 7.3 0" /><path d="m19.8 12.2 2.7-2.7a5.2 5.2 0 0 1 7.3 7.3l-6 6a5.2 5.2 0 0 1-7.3 0" /><path d="m11 21 10-10" /></svg></span>
        <b>Referral Exchange</b>
      </a>
      <nav className="market-nav" aria-label="Główna nawigacja">
        {user ? <>
          <button type="button" className={activeTab === "start" ? "nav-active" : ""} onClick={() => setActiveTab("start")}>⌂ Start</button>
          <button type="button" className={activeTab === "dashboard" ? "nav-active" : ""} onClick={() => setActiveTab("dashboard")}>Dashboard</button>
          <button type="button" className="nav-add" onClick={() => beginReferralFlow("directory")}><span aria-hidden="true">＋</span> Dodaj</button>
          <button type="button" className={activeTab === "directory" ? "nav-active" : ""} onClick={() => setActiveTab("directory")}>Katalog</button>
          <button type="button" className={activeTab === "discover" ? "nav-active" : ""} onClick={() => setActiveTab("discover")}>Giełda</button>
        </> : <>
          <button type="button" className={activeTab === "start" ? "nav-active" : ""} onClick={() => setActiveTab("start")}>⌂ Start</button>
          <button type="button" className="nav-register" onClick={() => { setMode("signup"); setActiveTab("account"); }}>Zarejestruj się</button>
          <button type="button" className={activeTab === "directory" ? "nav-active" : ""} onClick={() => setActiveTab("directory")}>Katalog</button>
          <button type="button" className={activeTab === "discover" ? "nav-active" : ""} onClick={() => setActiveTab("discover")}>Giełda</button>
        </>}
      </nav>
      <div className="market-account">
        <div className={"nav-popover-wrap nav-search-wrap" + (searchOpen ? " is-open" : "")}>
          <button type="button" className="nav-search-button" aria-expanded={searchOpen} aria-label="Otwórz wyszukiwarkę" onClick={() => { setSearchOpen(value => !value); setNotificationsOpen(false); setAvatarOpen(false); }}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></svg><span>Szukaj</span>
          </button>
          <form className="nav-search-inline" aria-hidden={!searchOpen} inert={!searchOpen} onSubmit={submitGlobalSearch}>
            <div className="nav-search-scopes" role="group" aria-label="Zakres wyszukiwania">
              <button type="button" className={searchScope === "directory" ? "selected" : ""} onClick={() => setSearchScope("directory")}>Katalog</button>
              <button type="button" className={searchScope === "exchange" ? "selected" : ""} onClick={() => setSearchScope("exchange")}>Giełda</button>
            </div>
            <input value={globalSearchQuery} onChange={event => setGlobalSearchQuery(event.target.value)} placeholder="Szukaj dostawcy lub oferty…" maxLength="120" aria-label="Szukaj dostawcy lub oferty"/>
            <button type="submit" className="nav-search-submit" disabled={!searchOpen || !globalSearchQuery.trim()}>↵</button>
          </form>
        </div>
        {user && <div className="nav-popover-wrap">
          <button type="button" className="nav-icon-button notification-button" aria-label="Powiadomienia" aria-expanded={notificationsOpen} onClick={() => { setNotificationsOpen(value => !value); setSearchOpen(false); setAvatarOpen(false); }}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg>
            {notificationCount > 0 && <span className="notification-badge">{notificationCount > 9 ? "9+" : notificationCount}</span>}
          </button>
          {notificationsOpen && <div className="nav-popover notifications-popover">
            <div className="nav-popover-heading"><div><b>Powiadomienia</b><small>Aktualizacje wymian</small></div><button type="button" aria-label="Zamknij powiadomienia" onClick={() => setNotificationsOpen(false)}>×</button></div>
            {notificationItems.length ? <div className="notification-list">{notificationItems.map(item => <button type="button" key={item.exchangeId} onClick={() => { setActiveTab("activity"); setNotificationsOpen(false); }}>
              <span className="notification-dot"/><span><b>{item.role === "owner" && item.exchangeStatus === "requested" ? "Nowa prośba o wymianę" : item.role === "requester" && item.exchangeStatus === "accepted" ? "Wymiana zaakceptowana" : "Aktualizacja wymiany"}</b><small>{item.offerTitle} · @{item.counterpartyHandle}</small></span><span className="notification-arrow">›</span>
            </button>)}</div> : <div className="notification-empty"><span>✓</span><b>Brak nowych powiadomień</b><small>Informacje o prośbach i statusach wymian pojawią się tutaj.</small></div>}
            <button type="button" className="notification-footer" onClick={() => { setActiveTab("activity"); setNotificationsOpen(false); }}>Przejdź do wymian →</button>
          </div>}
        </div>}
        <button className="theme-toggle" type="button" onClick={() => setTheme(current => current === "dark" ? "light" : "dark")} aria-label={theme === "dark" ? "Włącz jasny motyw" : "Włącz ciemny motyw"} title={theme === "dark" ? "Włącz jasny motyw" : "Włącz ciemny motyw"}><span aria-hidden="true">{theme === "dark" ? "☀" : "☾"}</span></button>
        {user ? <div className="nav-popover-wrap">
          <button type="button" className="avatar-button" aria-label="Menu konta" aria-expanded={avatarOpen} onClick={() => { setAvatarOpen(value => !value); setSearchOpen(false); setNotificationsOpen(false); }}>
            <span className="avatar-initial">{avatarInitial}</span>
          </button>
          {avatarOpen && <div className="nav-popover avatar-menu">
            <div className="avatar-menu-identity"><b>{user.name || "Twoje konto"}</b><small>{user.email}</small></div>
            <button type="button" onClick={() => { setActiveTab("my-referrals"); setAvatarOpen(false); refreshMyOffers().catch(e => setError(e.message)); refreshMyDirectoryReferrals().catch(e => setError(e.message)); }}>Moje polecenia</button>
            <button type="button" onClick={() => { setActiveTab("activity"); setAvatarOpen(false); }}>Moje wymiany</button>
            {adminAccess && <>
              <button type="button" onClick={() => { setActiveTab("provider-admin"); setAvatarOpen(false); refreshAdminProviderProposals().catch(e => setError(e.message)); }}>Propozycje dostawców</button>
              <button type="button" onClick={() => { setActiveTab("link-rules"); setAvatarOpen(false); refreshLinkRules().catch(e => setError(e.message)); }}>Reguły linków</button>
              <button type="button" onClick={() => { setActiveTab("admin"); setAvatarOpen(false); refreshAdminData().catch(e => setError(e.message)); }}>Centrum administratora</button>
            </>}
            <div className="avatar-menu-divider"/>
            <button type="button" className="avatar-logout" onClick={signOut} disabled={busy}>Wyloguj się</button>
          </div>}
        </div> : <button type="button" className="account-login" onClick={() => { setMode("signin"); setActiveTab("account"); }}>Zaloguj się</button>}
      </div>
    </header>

    {activeTab === "discover" && <section className="market-hero marketplace-hero">
      <div className="marketplace-hero-copy"><p className="market-kicker">REFERRAL EXCHANGE · POLSKA</p><h1>Marketplace<br/><em>zweryfikowanych poleceń</em></h1><p className="market-lead">Wymieniaj polecenia z osobami o potwierdzonej historii. Linki i kody są chronione do momentu akceptacji wymiany.</p></div>
      <div className="marketplace-trust"><span className="trust-icon">✓</span><div><b>{offers.length.toLocaleString("pl-PL")} aktywnych ofert</b><small>{providerCatalog.length} dostawców w katalogu</small></div></div>
      <div className="marketplace-search"><span aria-hidden="true">⌕</span><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Szukaj po nazwie dostawcy (np. Revolut, Wise, Trading 212, Shopify)…" aria-label="Szukaj ofert"/></div>
      <div className="marketplace-categories" role="group" aria-label="Kategorie ofert">{["Wszystkie","Finanse","Inwestycje","E-commerce","Przelewy"].map(category => <button key={category} className={selectedCategory === category ? "category-active" : ""} onClick={() => setSelectedCategory(category)}>{category}</button>)}</div>
    </section>}

    {(notice || error) && <div className={error ? "market-alert alert-error" : "market-alert"}>{error || notice}<button onClick={() => {setError("");setNotice("");}}>×</button></div>}

    {activeTab === "account" && !user && <div className="create-layout account-layout">
      <div>
        <p className="market-kicker">TWOJE KONTO</p>
        <h2>{pendingVerification ? "Potwierdź adres e-mail" : mode === "signin" ? "Zaloguj się" : "Utwórz konto"}</h2>
        <p>{pendingVerification
          ? "Wpisz jednorazowy kod OTP wysłany przez Neon na podany adres e-mail."
          : mode === "signin"
            ? "Zaloguj się, aby zarządzać ofertami i wymianami."
            : "Rejestracja wymaga potwierdzenia adresu e-mail."}</p>
        {!pendingVerification && <div className="hero-actions">
          <button type="button" className={mode === "signin" ? "" : "button-quiet"} onClick={() => {setMode("signin");setError("");setNotice("");}}>Logowanie</button>
          <button type="button" className={mode === "signup" ? "" : "button-quiet"} onClick={() => {setMode("signup");setError("");setNotice("");}}>Rejestracja</button>
        </div>}
      </div>
      <form className="market-form create-card" onSubmit={pendingVerification ? (e) => {e.preventDefault(); verifyEmail();} : mode === "signin" ? signIn : signUp}>
        {pendingVerification ? <>
          <label>Adres e-mail<input type="email" required autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} /></label>
          <label>Kod weryfikacyjny OTP<input required inputMode="numeric" autoComplete="one-time-code" value={otp} onChange={e=>setOtp(e.target.value)} placeholder="Kod z wiadomości e-mail" /></label>
          <button className="form-submit" disabled={busy || !email.trim() || !otp.trim()}>{busy ? "Weryfikuję…" : "Potwierdź e-mail →"}</button>
          <button type="button" className="text-button" disabled={busy} onClick={() => {setPendingVerification(false);setOtp("");setMode("signup");}}>Wróć</button>
        </> : <>
          {mode === "signup" && <label>Nazwa wyświetlana<input required minLength="2" maxLength="80" autoComplete="name" value={displayName} onChange={e=>setDisplayName(e.target.value)} placeholder="Jak mamy Cię wyświetlać?" /></label>}
          <label>Adres e-mail<input type="email" required autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="name@example.com" /></label>
          <label>Hasło<input type="password" required minLength={8} autoComplete={mode === "signin" ? "current-password" : "new-password"} value={password} onChange={e=>setPassword(e.target.value)} placeholder="Co najmniej 8 znaków" /></label>
          <button className="form-submit" disabled={busy || !email.trim() || !password}>{busy ? "Proszę czekać…" : mode === "signin" ? "Zaloguj się →" : "Utwórz konto →"}</button>
        </>}
        <small className="form-note">Środowisko testowe. Nie używaj hasła wykorzystywanego w innych serwisach.</small>
      </form>
    </div>}

    <section className="market-content">
      {activeTab === "start" && <div className="rx-start">
        <div className="rx-stepper"><span className="current">01</span><i/><span>02</span><i/><span>03</span><i/><span>04</span></div>
        <p className="market-kicker">REFERRAL EXCHANGE · TWOJA SPOŁECZNOŚĆ</p>
        <h1>Co chcesz <em>zrobić?</em></h1>
        <p className="rx-subtitle">Wybierz, jak chcesz wykorzystać swój referral.</p>
        <div className="rx-choice-grid">
          <button className="rx-choice rx-choice-catalog" onClick={() => beginReferralFlow("directory")}>
            <span className="rx-choice-icon">＋</span><h2>Dodaj link</h2><p>Utwórz jedno polecenie, którym zarządzisz później w Moich poleceniach.</p><strong>Dodaj link <span>→</span></strong>
          </button>
          <button className="rx-choice rx-choice-exchange" onClick={() => setActiveTab("discover")}>
            <span className="rx-choice-icon">⇄</span><h2>Giełda</h2><p>Przeglądaj istniejące oferty i szukaj wymiany.</p><strong>Przeglądaj giełdę <span>→</span></strong>
          </button>
        </div>
        <div className="rx-benefits"><span>ϟ Szybko</span><span>♢ Bezpiecznie</span><span>♧ W społeczności</span></div>
        <div className="rx-start-links"><button className="secondary" onClick={() => setActiveTab("directory")}>Przeglądaj katalog</button><button className="secondary" onClick={() => setActiveTab("discover")}>Przejdź do giełdy</button></div>
      </div>}

      {activeTab === "dashboard" && user && <div className="market-section re-dashboard">
        <div className="re-dashboard-heading">
          <div><p className="market-kicker">CENTRUM DOWODZENIA // REFERRAL EXCHANGE</p><h1>Witaj ponownie, <em>{user.name || user.email?.split("@")[0] || "użytkowniku"}</em></h1><p>Podsumowanie Twoich poleceń, aktywności i wymian w jednym miejscu.</p></div>
          <div className="re-dashboard-actions"><button className="secondary" onClick={() => setActiveTab("my-referrals")}>Moje polecenia ↗</button><button onClick={() => beginReferralFlow("directory")}>＋ Dodaj referral</button></div>
        </div>
        <div className="re-dashboard-stats">
          <article><span>▤</span><small>Wszystkie polecenia</small><b>{myReferralItems.length}</b><em>katalog + giełda</em></article>
          <article><span>◉</span><small>Wyświetlenia poleceń</small><b>{myReferralItems.reduce((sum,item)=>sum+(Number(item.viewsCount)||0),0).toLocaleString("pl-PL")}</b><em>łącznie w katalogu</em></article>
          <article><span>⇄</span><small>Wymiany</small><b>{exchanges.length}</b><em>{exchanges.filter(x=>["requested","accepted","in_progress"].includes(x.exchangeStatus)).length} aktywnych procesów</em></article>
          <article><span>◷</span><small>Oczekujące</small><b>{myReferralItems.filter(item=>item.status==="pending_review" || item.status==="draft").length + exchanges.filter(x=>x.exchangeStatus==="requested").length}</b><em>moderacja lub akceptacja</em></article>
        </div>
        <div className="re-dashboard-grid">
          <section className="re-dashboard-panel re-dashboard-main">
            <div className="re-dashboard-panel-head"><div><p className="market-kicker">TWOJA AKTYWNOŚĆ</p><h2>Ostatnie polecenia</h2></div><button className="text-button" onClick={()=>setActiveTab("my-referrals")}>Zobacz wszystkie →</button></div>
            {myReferralItems.length ? <div className="re-dashboard-list">{myReferralItems.slice(0,5).map(item=><div className="re-dashboard-item" key={item.source+":"+item.id}><span className="re-dashboard-avatar">{(item.provider||item.title||"R").slice(0,1).toUpperCase()}</span><div><b>{item.title || item.provider || "Polecenie"}</b><small>{item.provider} · {item.source==="catalog" ? "Katalog" : "Giełda"} · {moneylessDate(item.updatedAt||item.createdAt)}</small></div><span className={"re-dashboard-status "+(item.status==="published"||item.status==="active"?"is-good":item.status==="pending_review"?"is-wait":"")}>{item.status==="published"?"Opublikowane":item.status==="active"?"Aktywne":item.status==="pending_review"?"W moderacji":item.status==="paused"?"Wstrzymane":item.status==="draft"?"Szkic":item.status||"—"}</span></div>)}</div> : <div className="re-dashboard-empty"><b>Twoja baza jest jeszcze pusta</b><p>Dodaj pierwsze polecenie, aby zacząć budować swoją obecność.</p><button onClick={()=>beginReferralFlow("directory")}>Dodaj pierwsze polecenie →</button></div>}
          </section>
          <section className="re-dashboard-panel">
            <div className="re-dashboard-panel-head"><div><p className="market-kicker">SZYBKI DOSTĘP</p><h2>Twoje przestrzenie</h2></div></div>
            <button className="re-dashboard-link" onClick={()=>setActiveTab("my-referrals")}><span>▤</span><div><b>Moje polecenia</b><small>Zarządzaj katalogiem i ofertami</small></div><i>→</i></button>
            <button className="re-dashboard-link" onClick={()=>setActiveTab("directory")}><span>⌕</span><div><b>Katalog</b><small>Odkrywaj publiczne polecenia</small></div><i>→</i></button>
            <button className="re-dashboard-link" onClick={()=>setActiveTab("discover")}><span>⇄</span><div><b>Giełda</b><small>Znajdź partnerów do wymiany</small></div><i>→</i></button>
            <button className="re-dashboard-link" onClick={()=>setActiveTab("propose-provider")}><span>＋</span><div><b>Zaproponuj dostawcę</b><small>Rozszerz bazę serwisów</small></div><i>→</i></button>
          </section>
        </div>
        <section className="re-dashboard-panel re-dashboard-exchanges">
          <div className="re-dashboard-panel-head"><div><p className="market-kicker">WSPÓŁPRACA</p><h2>Ostatnie wymiany</h2></div><button className="text-button" onClick={()=>setActiveTab("my-referrals")}>Zarządzaj poleceniami →</button></div>
          {exchanges.length ? exchanges.slice(0,4).map(exchange=><div className="re-dashboard-item" key={exchange.exchangeId}><span className="re-dashboard-avatar">⇄</span><div><b>{exchange.offerTitle || exchange.title || "Wymiana poleceń"}</b><small>{exchange.role==="owner"?"Twoja oferta":"Twoja prośba"} · {moneylessDate(exchange.updatedAt||exchange.createdAt)}</small></div><span className="re-dashboard-status">{statusNames[exchange.exchangeStatus]||exchange.exchangeStatus||"—"}</span></div>) : <div className="re-dashboard-empty compact"><p>Nie masz jeszcze żadnych wymian. Przejdź do Giełdy, aby znaleźć pierwszego partnera.</p><button className="secondary" onClick={()=>setActiveTab("discover")}>Otwórz giełdę →</button></div>}
        </section>
      </div>}

      {activeTab === "wizard" && <div className="rx-wizard">
        <div className="rx-wizard-top"><button className="rx-back" onClick={() => createStep === 1 ? setActiveTab("start") : setCreateStep(v => v-1)}>← Wróć</button><div className="rx-crumb">Dodaj referral <span>/</span> <b>{createDestination === "directory" ? "Katalog" : "Giełda"}</b></div>
          <div className="rx-stepper">{["Dostawca","Formularz","Podsumowanie"].map((label,i)=><React.Fragment key={label}><div className={createStep >= i+1 ? "active" : ""}><span>{createStep > i+1 ? "✓" : i+1}</span><small>{label}</small></div>{i<2 && <i className={createStep > i+1 ? "filled" : ""}/>}</React.Fragment>)}</div>
        </div>
        <div className="rx-wizard-card">
          {createStep === 1 && <>
            <h1>Jaki dostawca?</h1><p className="rx-subtitle">Wybierz, do jakiego serwisu chcesz dodać referral.</p>
            <div className="rx-search"><span>⌕</span><input value={providerSearch} onChange={e=>setProviderSearch(e.target.value)} placeholder="Wybierz lub wyszukaj dostawcę"/></div>
            <div className="rx-provider-list">{providers.filter(p=>p.providerName.toLowerCase().includes(providerSearch.toLowerCase())).map(p=><button key={p.providerId} className={selectedProviderId===p.providerId ? "selected" : ""} onClick={()=>{setSelectedProviderId(p.providerId);const prog=p.programs?.[0];setSelectedProgramId(prog?.programId||"");setSelectedVariantId(prog?.variants?.[0]?.variantId||"");setCreateStep(2);}}><span className="rx-provider-logo">{p.providerName.slice(0,1).toUpperCase()}</span><b>{p.providerName}</b><small>{p.programs?.length || 0} programów</small><span className="rx-chevron">›</span></button>)}</div>
            <button className="rx-propose" onClick={()=>{setActiveTab("propose-provider");refreshMyProviderProposals().catch(e=>setError(e.message));}}>＋ Zaproponuj nowego dostawcę <span>›</span></button>
            {!providers.length && <p className="rx-empty-note">Katalog dostawców jest pusty. Możesz zaproponować nowego dostawcę.</p>}
          </>}
          {createStep === 2 && <>
            <h1>Dodaj referral</h1><p className="rx-subtitle">Uzupełnij informacje o poleceniu dla {selectedProvider?.providerName || "wybranego dostawcy"}.</p>
            <form className="rx-form" onSubmit={e=>{e.preventDefault();setCreateStep(3);}}>
              <label>Program / rynek<select required value={selectedVariantId} onChange={e=>{setSelectedVariantId(e.target.value);const v=availableVariants.find(x=>x.variantId===e.target.value);if(v)setSelectedProgramId(v.programId);}}><option value="">Wybierz program i rynek</option>{availablePrograms.flatMap(program=>(program.variants||[]).map(v=><option key={v.variantId} value={v.variantId}>{program.programName} · {v.countryCode} · {v.currency}</option>))}</select></label>
              <label>Tytuł oferty<input required minLength="3" maxLength="140" value={wizardForm.title} onChange={e=>setWizardForm({...wizardForm,title:e.target.value})} placeholder="Np. Bonus dla nowych użytkowników"/></label>
              <label>Opis korzyści<textarea rows="3" maxLength="2000" value={wizardForm.description} onChange={e=>setWizardForm({...wizardForm,description:e.target.value})} placeholder="Opisz, co zyskuje osoba korzystająca z referral…"/></label>
              {createDestination === "exchange" && <label>Korzyść / nagroda<input value={wizardForm.rewardSummary} onChange={e=>setWizardForm({...wizardForm,rewardSummary:e.target.value})} placeholder="Np. 20 EUR po spełnieniu warunków"/></label>}
              {createDestination === "directory" && <label>Kategoria<select value={wizardForm.category} onChange={e=>setWizardForm({...wizardForm,category:e.target.value})}>{["Finanse","E-commerce","Telekomunikacja","SaaS","Podróże","Gaming","Inne"].map(c=><option key={c}>{c}</option>)}</select></label>}
              <label>Link polecający<input type="url" value={wizardForm.referralUrl} onChange={e=>setWizardForm({...wizardForm,referralUrl:e.target.value})} placeholder="https://…"/></label>
              <label>Kod polecający<input value={wizardForm.referralCode} maxLength="512" onChange={e=>setWizardForm({...wizardForm,referralCode:e.target.value})} placeholder="Kod (opcjonalnie)"/></label>
              <div className="rx-form-actions"><button type="button" className="secondary" onClick={()=>setCreateStep(1)}>Wstecz</button><button disabled={!selectedVariantId || (!wizardForm.referralUrl.trim() && !wizardForm.referralCode.trim())}>Dalej: Podsumowanie →</button></div>
            </form>
          </>}
          {createStep === 3 && <>
            <h1>Sprawdź szczegóły</h1><p className="rx-subtitle">Potwierdź dane przed wysłaniem.</p>
            <div className="rx-summary"><span>DOSTAWCA</span><b>{selectedProvider?.providerName}</b><span>TYTUŁ</span><b>{wizardForm.title}</b><span>OPIS</span><p>{wizardForm.description || "—"}</p><span>LINK / KOD</span><b>{wizardForm.referralUrl || wizardForm.referralCode}</b><span>CEL</span><b>Jedno polecenie · Moje polecenia · automatyczna weryfikacja</b></div>
            <div className="rx-form-actions"><button className="secondary" onClick={()=>setCreateStep(2)}>Wstecz</button><button disabled={busy} onClick={async()=>{const r=await task(()=>directoryCreateReferral({providerId:selectedProviderId,marketVariantId:selectedVariantId,title:wizardForm.title,category:wizardForm.category,description:wizardForm.description,referralUrl:wizardForm.referralUrl,referralCode:wizardForm.referralCode}),"Referral zapisany w Moich poleceniach.");if(r?.ok){setCreatedReferralResult(r.body?.data?.referral || null);setCreateStep(4);refreshMyDirectoryReferrals().catch(e=>setError(e.message));}}}>Potwierdź i dodaj →</button></div>
          </>}
          {createStep === 4 && <div className="rx-success"><span>✓</span><h1>Dodano do Moich poleceń</h1><p>{createdReferralResult?.validationStatus === "verified" ? "Link przeszedł automatyczną weryfikację i został opublikowany w Katalogu. Możesz go teraz wystawić na Giełdzie z poziomu Moich poleceń." : createdReferralResult?.validationStatus === "rejected" ? "Link nie spełnia zatwierdzonych reguł dostawcy. Nie został opublikowany. Sprawdź dane i dodaj poprawny link." : "Wpis został zapisany. Ponieważ nie ma zatwierdzonej reguły lub link wymaga dodatkowego sprawdzenia, pozostaje niepubliczny do czasu weryfikacji."}</p><button className="secondary" onClick={()=>{setActiveTab("my-referrals");setCreateStep(1);setWizardForm({title:"",description:"",rewardSummary:"",referralUrl:"",referralCode:"",category:"Finanse"});refreshMyOffers().catch(e=>setError(e.message));refreshMyDirectoryReferrals().catch(e=>setError(e.message));}}>Otwórz Moje polecenia →</button></div>}
        </div>
      </div>}
      {activeTab === "discover" && <div className="market-section marketplace-results">
        <aside className="marketplace-filters">
          <div className="filters-heading"><b>Filtry</b><button onClick={() => {setQuery("");setSelectedCategory("Wszystkie");}}>Wyczyść</button></div>
          <div className="filter-group"><b>Kategoria</b>{["Wszystkie","Finanse","Inwestycje","E-commerce","Przelewy"].map(category => <button key={category} className={selectedCategory === category ? "filter-choice selected" : "filter-choice"} onClick={() => setSelectedCategory(category)}><span className="filter-radio"/>{category}</button>)}</div>
          <div className="filter-group"><b>Bezpieczeństwo</b><div className="filter-info"><span>✓</span><p>Oferty w katalogu są powiązane z zatwierdzonymi dostawcami.</p></div></div>
          <div className="filter-group"><b>Ochrona linków</b><div className="filter-info"><span>⌑</span><p>Dane referralowe są udostępniane dopiero po akceptacji wymiany.</p></div></div>
        </aside>
        <div className="marketplace-listing">
          <div className="listing-toolbar"><span>Wyświetlono <b>{filteredOffers.length}</b> {filteredOffers.length === 1 ? "ofertę" : "ofert"}</span><button className="outline-button" disabled={busy} onClick={() => task(refreshOffers, "Lista ofert odświeżona.")}>↻ Odśwież</button></div>
          {filteredOffers.length ? <div className="offer-grid">{filteredOffers.map(offer => <article className="offer-card" key={offer.offerId}>
            <div className="offer-card-top"><div className="provider-identity"><span className="provider-logo">{String(offer.providerKey || "R").slice(0,1).toUpperCase()}</span><div><b>{offer.providerKey}</b><small>{offer.programName}</small></div></div><span className="verified-tag">✓ Zweryfikowana</span></div>
            <p className="offer-match-policy">{offer.matchingMode === "wanted_providers"
              ? "Właściciel oczekuje: " + (offer.wantedProviderIds || []).map(id => providerCatalog.find(provider => provider.providerId === id)?.providerName).filter(Boolean).join(", ")
              : "Otwarta na propozycje wymiany"}</p>
            <div className="reward-box"><small>PREMIA ZA POLECENIE</small><b>{offer.rewardSummary || offer.title}</b><p>{offer.description || "Warunki programu sprawdź przed rozpoczęciem wymiany."}</p></div>
            <div className="offer-card-footer"><div className="seller-identity"><span className="seller-avatar">{String(offer.ownerHandle || "U").slice(0,1).toUpperCase()}</span><span><b>@{offer.ownerHandle}</b><small>Użytkownik Referral Exchange</small></span></div><button disabled={busy || !user} onClick={() => requestExchange(offer.offerId)}>{user ? "Poproś o wymianę" : "Zaloguj się"}</button></div>
          </article>)}</div> : <div className="empty-state"><span>⌕</span><h3>Nie znaleziono ofert</h3><p>Spróbuj zmienić kategorię lub wyszukiwaną frazę.</p></div>}
        </div>
      </div>}

      {activeTab === "directory" && <PublicDirectory user={user} providers={providerCatalog} adminAccess={adminAccess} busy={busy} runTask={task} initialSearch={directorySearchSeed} />}
      {activeTab === "providers" && <div className="market-section">
        <div className="section-heading"><div><p className="market-kicker">KATALOG</p><h2>Zatwierdzeni dostawcy</h2><p>Oferty można dodawać wyłącznie do zatwierdzonych programów i wariantów rynkowych.</p></div><button className="outline-button" disabled={busy} onClick={() => task(refreshCatalog, "Katalog dostawców odświeżony.")}>↻ Odśwież</button></div>
        {providers.length ? <div className="provider-grid">{providers.map(provider => <article className="provider-card" key={provider.providerId}>
          <div className="provider-card-mark">{provider.providerName.slice(0,1).toUpperCase()}</div>
          <div className="provider-card-info"><span className="provider-tag">ZATWIERDZONY DOSTAWCA</span><h3>{provider.providerName}</h3><p>{provider.programs.length} programów · {provider.activeOffers} aktywnych ofert</p>
            {provider.programs.map(program => <div className="provider-program-line" key={program.programId}><b>{program.programName}</b><small>{program.variants.map(v => v.countryCode + " · " + v.currency).join(" / ")}</small></div>)}
          </div>
          {safeExternalHref(provider.officialWebsite) && <a href={safeExternalHref(provider.officialWebsite)} target="_blank" rel="noopener noreferrer">Oficjalna strona ↗</a>}
        </article>)}</div> : <div className="empty-state"><span>⌕</span><h3>Katalog jest jeszcze pusty</h3><p>Nowi dostawcy pojawią się po ręcznym zatwierdzeniu przez administrację.</p>{user && <button onClick={() => setActiveTab("propose-provider")}>Zaproponuj dostawcę</button>}</div>}
      </div>}

      {activeTab === "propose-provider" && <div className="create-layout">
        <div><p className="market-kicker">ZGŁOSZENIE DO KATALOGU</p><h2>Zaproponuj nowego dostawcę</h2><p>To nie jest formularz dodawania oferty. Twoje zgłoszenie zobaczy wyłącznie administracja. Po zatwierdzeniu dostawca i program będą dostępne dla wszystkich użytkowników.</p><div className="security-note"><b>Ważne</b><span>Nie podawaj tutaj własnego linku ani kodu polecającego. Zgłoszenie nie publikuje oferty.</span></div>
          <h3>Moje zgłoszenia</h3>{myProviderProposals.length ? myProviderProposals.map(p=><div className="provider-program-line" key={p.proposalId}><b>{p.providerName} · {p.programName}</b><small>{({pending_review:"Oczekuje na weryfikację",needs_changes:"Wymaga uzupełnienia",approved:"Zatwierdzono",rejected:"Odrzucono"})[p.status] || p.status}</small>{p.reviewNote && <p>{p.reviewNote}</p>}</div>) : <p>Nie wysłano jeszcze żadnej propozycji.</p>}
        </div>
        <form className="market-form create-card" onSubmit={submitProviderProposal}>
          <label>Nazwa dostawcy / marki<input required minLength="2" maxLength="160" value={providerProposalForm.providerName} onChange={e=>setProviderProposalForm({...providerProposalForm,providerName:e.target.value})}/></label>
          <label>Kategoria działalności<input required minLength="2" maxLength="80" value={providerProposalForm.providerCategory} onChange={e=>setProviderProposalForm({...providerProposalForm,providerCategory:e.target.value})} placeholder="Np. fintech, e-commerce, telekomunikacja"/></label>
          <label>Oficjalna strona dostawcy<input required type="url" value={providerProposalForm.officialWebsite} onChange={e=>setProviderProposalForm({...providerProposalForm,officialWebsite:e.target.value})} placeholder="https://firma.example"/></label>
          <label>Nazwa programu poleceń<input required minLength="2" maxLength="160" value={providerProposalForm.programName} onChange={e=>setProviderProposalForm({...providerProposalForm,programName:e.target.value})}/></label>
          <label>Opis firmy<textarea required minLength="20" maxLength="3000" rows="3" value={providerProposalForm.companyDescription} onChange={e=>setProviderProposalForm({...providerProposalForm,companyDescription:e.target.value})}/></label>
          <label>Jak działa referral? (krok po kroku)<textarea required minLength="20" maxLength="4000" rows="4" value={providerProposalForm.referralMechanics} onChange={e=>setProviderProposalForm({...providerProposalForm,referralMechanics:e.target.value})}/></label>
          <div className="form-divider"><span>WARIANT RYNKOWY I NAGRODA</span></div>
          <div className="abuse-threshold-grid">
            <label>Kraj<input required maxLength="2" value={providerProposalForm.countryCode} onChange={e=>setProviderProposalForm({...providerProposalForm,countryCode:e.target.value.toUpperCase()})}/></label>
            <label>Język / locale<input required value={providerProposalForm.locale} onChange={e=>setProviderProposalForm({...providerProposalForm,locale:e.target.value})}/></label>
            <label>Waluta<input required maxLength="3" value={providerProposalForm.currency} onChange={e=>setProviderProposalForm({...providerProposalForm,currency:e.target.value.toUpperCase()})}/></label>
          </div>
          <label>Rodzaj nagrody<select value={providerProposalForm.rewardType} onChange={e=>setProviderProposalForm({...providerProposalForm,rewardType:e.target.value})}><option value="cash">Gotówka / premia</option><option value="discount">Rabat</option><option value="points">Punkty / cashback</option><option value="stock">Akcje / instrumenty</option><option value="product">Produkt / usługa</option><option value="other">Inna nagroda</option></select></label>
          <label>Wartość nagrody<input maxLength="160" value={providerProposalForm.rewardValue} onChange={e=>setProviderProposalForm({...providerProposalForm,rewardValue:e.target.value})} placeholder="Np. 50"/></label>
          <label>Opis nagrody i warunków<textarea required minLength="10" maxLength="1000" rows="3" value={providerProposalForm.rewardDescription} onChange={e=>setProviderProposalForm({...providerProposalForm,rewardDescription:e.target.value})}/></label>
          <label>Warunki, ograniczenia i kwalifikacja<textarea required minLength="10" maxLength="3000" rows="3" value={providerProposalForm.eligibilityAndConditions} onChange={e=>setProviderProposalForm({...providerProposalForm,eligibilityAndConditions:e.target.value})}/></label>
          <label>Oficjalny regulamin / strona programu<input type="url" value={providerProposalForm.termsUrl} onChange={e=>setProviderProposalForm({...providerProposalForm,termsUrl:e.target.value})} placeholder="https://…"/></label>
          <label>Dodatkowe źródło potwierdzające program<input type="url" value={providerProposalForm.evidenceUrl} onChange={e=>setProviderProposalForm({...providerProposalForm,evidenceUrl:e.target.value})} placeholder="https://…"/></label>
          <label>Uwagi dla administracji<textarea maxLength="2000" rows="2" value={providerProposalForm.submitterNote} onChange={e=>setProviderProposalForm({...providerProposalForm,submitterNote:e.target.value})}/></label>
          <button className="form-submit" disabled={busy}>{busy ? "Wysyłam…" : "Wyślij do weryfikacji →"}</button>
          <small className="form-note">Limit antyspamowy: maksymalnie 2 zgłoszenia na konto w ciągu 30 dni.</small>
        </form>
      </div>}


      {activeTab === "my-referrals" && <div className="market-section my-referrals-page">
        <div className="my-referrals-heading">
          <div><p className="market-kicker">MOJA BAZA // REFERRALE</p><h2>Moje <em>polecenia</em></h2><p>Zarządzaj swoimi referralami, dodanymi do Katalogu i wystawionymi na Giełdzie.</p></div>
          <div className="my-referrals-quick-actions"><button className="outline-button" onClick={() => beginReferralFlow("directory")}>＋ Dodaj do katalogu</button><button onClick={() => beginReferralFlow("exchange")}>⇄ Wystaw na giełdę</button></div>
        </div>
        <div className="my-referral-stats">
          <div className="my-referral-stat stat-total"><span>▤</span><b>{myReferralItems.length}</b><small>Wszystkie polecenia</small></div>
          <div className="my-referral-stat stat-active"><span>✓</span><b>{myReferralItems.filter(item => item.status === "published" || item.status === "active").length}</b><small>Aktywne</small></div>
          <div className="my-referral-stat stat-review"><span>◷</span><b>{myReferralItems.filter(item => item.status === "pending_review").length}</b><small>W moderacji</small></div>
          <div className="my-referral-stat stat-paused"><span>Ⅱ</span><b>{myReferralItems.filter(item => item.status === "paused").length}</b><small>Wstrzymane</small></div>
          <div className="my-referral-stat stat-closed"><span>▣</span><b>{myReferralItems.filter(item => item.status === "closed" || item.status === "rejected").length}</b><small>Zamknięte</small></div>
        </div>
        <div className="my-referral-toolbar">
          <div className="my-referral-tabs">
            <button className={myReferralFilter === "all" ? "selected" : ""} onClick={() => setMyReferralFilter("all")}>Wszystkie</button>
            <button className={myReferralFilter === "catalog" ? "selected" : ""} onClick={() => setMyReferralFilter("catalog")}>▤ Katalog ({myReferralItems.filter(x=>x.source==="catalog").length})</button>
            <button className={myReferralFilter === "exchange" ? "selected" : ""} onClick={() => setMyReferralFilter("exchange")}>⇄ Giełda ({myReferralItems.filter(x=>x.source==="exchange" || x.listingStatus==="active").length})</button>
            <button className={myReferralFilter === "drafts" ? "selected" : ""} onClick={() => setMyReferralFilter("drafts")}>✎ Szkice ({myReferralItems.filter(x=>["draft","pending_review"].includes(x.status)).length})</button>
          </div>
          <div className="my-referral-search"><span>⌕</span><input value={myReferralSearch} onChange={e=>setMyReferralSearch(e.target.value)} placeholder="Szukaj w swoich poleceniach…"/></div>
          <select aria-label="Sortowanie poleceń" value={myReferralSort} onChange={e=>setMyReferralSort(e.target.value)}><option value="newest">Najnowsze</option><option value="oldest">Najstarsze</option></select>
        </div>
        {filteredMyReferralItems.length ? <div className="exchange-list my-referral-list">{filteredMyReferralItems.map(item => item.source === "catalog" ? <article className="exchange-card my-referral-card" key={"catalog-" + item.id}>
          <div className="exchange-main"><div><span className="exchange-role">KATALOG · {item.provider} · {item.market}</span><h3>{item.title}</h3><p>{item.viewsCount} wyświetleń{item.moderationNote ? " · " + item.moderationNote : ""}</p></div><span className={"exchange-status status-" + item.status}>{({pending_review:"Weryfikacja",published:"Opublikowany",paused:"Wstrzymany",rejected:"Odrzucony"})[item.status] || item.status}</span></div>
          <div className="exchange-actions">
            {item.status === "published" && <button className="outline-button" disabled={busy} onClick={() => updateDirectoryReferral(item.id,"paused")}>Wstrzymaj w Katalogu</button>}
            {["paused","rejected"].includes(item.status) && <button disabled={busy} onClick={() => updateDirectoryReferral(item.id,"pending_review")}>Wyślij ponownie</button>}
            {item.referralEntryId && ["verified","legacy_moderated"].includes(item.validationStatus) && item.catalogStatus === "published" && <>
              <button type="button" disabled={busy} onClick={() => setListingEditor({
                referralEntryId: item.referralEntryId,
                matchingMode: item.matchingMode || "open_to_proposals",
                wantedProviderIds: item.wantedProviderIds || [],
              })}>{item.listingStatus === "active" ? "Zmień ustawienia giełdy" : item.listingStatus === "paused" ? "Wznów / edytuj giełdę" : "Wystaw na giełdę"}</button>
              {item.listingStatus === "active" && <button type="button" className="outline-button" disabled={busy} onClick={() => changeExchangeListing(item.referralEntryId,"paused")}>Wstrzymaj na giełdzie</button>}
              {["active","paused"].includes(item.listingStatus) && <button type="button" className="danger-button" disabled={busy} onClick={() => changeExchangeListing(item.referralEntryId,"closed")}>Usuń z giełdy</button>}
            </>}
          </div>
          {listingEditor?.referralEntryId === item.referralEntryId && <form className="listing-editor" onSubmit={saveExchangeListing}>
            <div><b>Wystaw polecenie na Giełdzie</b><small>Wpis w Katalogu i Moich poleceniach pozostanie bez zmian.</small></div>
            <label className="listing-mode-option">
              <input type="radio" name={"listing-mode-" + item.id} checked={listingEditor.matchingMode === "open_to_proposals"} onChange={() => setListingEditor({...listingEditor,matchingMode:"open_to_proposals",wantedProviderIds:[]})}/>
              <span><b>Oczekuję propozycji</b><small>Każdy użytkownik może zaproponować wymianę.</small></span>
            </label>
            <label className="listing-mode-option">
              <input type="radio" name={"listing-mode-" + item.id} checked={listingEditor.matchingMode === "wanted_providers"} onChange={() => setListingEditor({...listingEditor,matchingMode:"wanted_providers"})}/>
              <span><b>Wybieram dostawców</b><small>Wymiana tylko z wybranymi dostawcami.</small></span>
            </label>
            {listingEditor.matchingMode === "wanted_providers" && <div className="listing-provider-grid">
              {providers.map(provider => <label key={provider.providerId}>
                <input type="checkbox" checked={listingEditor.wantedProviderIds.includes(provider.providerId)} onChange={event => setListingEditor(current => ({
                  ...current,
                  wantedProviderIds: event.target.checked
                    ? [...current.wantedProviderIds, provider.providerId]
                    : current.wantedProviderIds.filter(id => id !== provider.providerId),
                }))}/>
                <span>{provider.providerName}</span>
              </label>)}
            </div>}
            {listingEditor.matchingMode === "wanted_providers" && listingEditor.wantedProviderIds.length === 0 && <small className="listing-validation">Wybierz przynajmniej jednego dostawcę.</small>}
            <div className="exchange-actions">
              <button type="submit" disabled={busy || (listingEditor.matchingMode === "wanted_providers" && listingEditor.wantedProviderIds.length === 0)}>{busy ? "Zapisuję…" : "Zapisz ustawienia giełdy →"}</button>
              <button type="button" className="outline-button" onClick={() => setListingEditor(null)}>Anuluj</button>
            </div>
          </form>}
        </article> : <article className="exchange-card my-referral-card" key={"exchange-" + item.id}>
          <div className="exchange-main"><div><span className="exchange-role">GIEŁDA · {item.provider} · {item.market}</span><h3>{item.title}</h3><p>{item.rewardSummary || "Bez opisu korzyści"} · aktualizacja {moneylessDate(item.updatedAt)}</p></div><span className={"exchange-status status-" + item.status}>{({draft:"Szkic",active:"Aktywna",paused:"Wstrzymana",closed:"Zamknięta"})[item.status] || item.status}</span></div>
          <div className="exchange-actions">
            <button className="outline-button" disabled={busy || item.status === "closed"} onClick={() => setEditingOffer({ offerId: item.id, title: item.title, description: item.description || "", rewardSummary: item.rewardSummary || "" })}>Edytuj</button>
            {item.status === "active" && <button className="outline-button" disabled={busy} onClick={() => manageOffer(item.id,"pause")}>Wstrzymaj</button>}
            {["draft","paused"].includes(item.status) && <button disabled={busy} onClick={() => task(() => marketplaceOfferAction(item.id,"publish"),"Oferta została opublikowana.").then(r => r?.ok && refreshMyOffers())}>Opublikuj</button>}
            {["draft","active","paused"].includes(item.status) && <button className="danger-button" disabled={busy} onClick={() => manageOffer(item.id,"close")}>Zamknij</button>}
          </div>
          {editingOffer?.offerId === item.id && <form className="market-form" onSubmit={saveOfferEdit}>
            <label>Tytuł<input required minLength="3" maxLength="120" value={editingOffer.title} onChange={e=>setEditingOffer({...editingOffer,title:e.target.value})}/></label>
            <label>Opis<textarea maxLength="4000" rows="3" value={editingOffer.description} onChange={e=>setEditingOffer({...editingOffer,description:e.target.value})}/></label>
            <label>Korzyść<input maxLength="500" value={editingOffer.rewardSummary} onChange={e=>setEditingOffer({...editingOffer,rewardSummary:e.target.value})}/></label>
            <div className="exchange-actions"><button className="form-submit" disabled={busy}>Zapisz zmiany</button><button type="button" className="outline-button" onClick={()=>setEditingOffer(null)}>Anuluj</button></div>
          </form>}
        </article>)}</div> : <div className="empty-state"><span>＋</span><h3>Nie masz jeszcze poleceń</h3><p>Dodaj pierwszy link polecający. Po zapisaniu będzie widoczny w Twojej bazie.</p><button onClick={() => beginReferralFlow("directory")}>Dodaj polecenie</button></div>}
      </div>}

      {activeTab === "activity" && <div className="market-section">
        <div className="section-heading"><div><p className="market-kicker">PANEL UŻYTKOWNIKA</p><h2>Moje wymiany</h2><p>Monitoruj prośby i aktualny status transakcji.</p></div><button className="outline-button" disabled={busy} onClick={() => task(refreshExchanges, "Lista wymian odświeżona.")}>↻ Odśwież</button></div>
        {exchanges.length ? <div className="exchange-list">{exchanges.map(x => <article className="exchange-card" key={x.exchangeId}>
          <div className="exchange-main"><div><span className="exchange-role">{x.role === "owner" ? "TWOJA OFERTA" : "PROŚBA O WYMIANĘ"}</span><h3>{x.offerTitle}</h3><p>{x.role === "owner" ? "Użytkownik" : "Właściciel"} <b>@{x.counterpartyHandle}</b> · {moneylessDate(x.createdAt)}</p></div><span className={`exchange-status status-${x.exchangeStatus}`}>{statusNames[x.exchangeStatus] || x.exchangeStatus}</span></div>
          <div className="exchange-actions">
            {x.role === "owner" && x.exchangeStatus === "requested" && <button disabled={busy} onClick={() => exchangeAction(x.exchangeId,"accept","Wymiana zaakceptowana.")}>Akceptuj</button>}
            {x.role === "requester" && x.exchangeStatus === "accepted" && <button disabled={busy} onClick={() => exchangeAction(x.exchangeId,"start","Wymiana rozpoczęta.")}>Rozpocznij</button>}
            {["owner","requester"].includes(x.role) && ["accepted","in_progress","completed"].includes(x.exchangeStatus) && <button className="outline-button" disabled={busy} onClick={() => reveal(x.exchangeId)}>{x.role === "owner" ? "Otwórz mój referral" : "Pokaż referral"}</button>}
            {x.exchangeStatus === "in_progress" && !(x.role === "owner" ? x.ownerCompletionConfirmed : x.requesterCompletionConfirmed) && <button disabled={busy} onClick={() => exchangeAction(x.exchangeId,"confirm-completion","Potwierdzono wykonanie Twojej części wymiany.")}>Potwierdź zakończenie</button>}
            {["requested","accepted","in_progress"].includes(x.exchangeStatus) && !x.ownerCompletionConfirmed && !x.requesterCompletionConfirmed && <button className="danger-button" disabled={busy} onClick={() => exchangeAction(x.exchangeId,"cancel","Wymiana anulowana.")}>Anuluj</button>}
            {["in_progress","completed"].includes(x.exchangeStatus) && <button className="outline-button" disabled={busy} onClick={() => exchangeAction(x.exchangeId,"dispute","Zgłoszono spór.")}>Zgłoś problem</button>}
          </div>
          {x.exchangeStatus === "in_progress" && <p className="exchange-confirmation-state">Potwierdzenia: sprzedający <b>{x.ownerCompletionConfirmed ? "potwierdził" : "oczekuje"}</b> · kupujący <b>{x.requesterCompletionConfirmed ? "potwierdził" : "oczekuje"}</b>. {x.role === "owner" ? (x.ownerCompletionConfirmed ? "Twoje potwierdzenie zapisano." : "Potwierdź, gdy Twoja część wymiany jest wykonana.") : (x.requesterCompletionConfirmed ? "Twoje potwierdzenie zapisano." : "Potwierdź, gdy otrzymasz referral i wykonasz wymagane czynności.")}</p>}
          {x.exchangeStatus === "completed" && <p className="exchange-confirmation-state">Obie strony potwierdziły realizację wymiany.</p>}
          {revealedReferral && revealedReferral.exchangeId === x.exchangeId && <div className="referral-reveal"><b>Dane referralowe</b>{safeExternalHref(revealedReferral.referralUrl) && <a href={safeExternalHref(revealedReferral.referralUrl)} target="_blank" rel="noopener noreferrer">Otwórz link polecający ↗</a>}{revealedReferral.referralCode && <code>{revealedReferral.referralCode}</code>}</div>}
        </article>)}</div> : <div className="empty-state"><span>↗</span><h3>Nie masz jeszcze wymian</h3><p>Przejdź do odkrywania ofert i wyślij pierwszą prośbę.</p><button onClick={() => setActiveTab("discover")}>Przeglądaj oferty</button></div>}
      </div>}

      {activeTab === "link-rules" && adminAccess && <div className="market-section link-rules-page">
        <div className="section-heading">
          <div><p className="market-kicker">ADMINISTRACJA · WALIDACJA LINKÓW</p><h2>Reguły linków polecających</h2><p>Tylko domeny i ścieżki zatwierdzone tutaj mogą automatycznie publikować polecenia w Katalogu. Reguła jest wersjonowana; nowa wersja zastępuje aktywną, ale zachowuje historię.</p></div>
          <div className="exchange-actions">
            <button type="button" className="outline-button" onClick={() => { setActiveTab("provider-admin"); refreshAdminProviderProposals().catch(e=>setError(e.message)); }}>Propozycje dostawców</button>
            <button type="button" className="outline-button" disabled={busy} onClick={() => task(refreshLinkRules,"Reguły linków odświeżone.")}>↻ Odśwież</button>
          </div>
        </div>
        <form className="market-form link-rule-form" onSubmit={submitLinkRule}>
          <div className="form-divider"><span>NOWA REGUŁA · WERSJA AKTYWNA</span><small>Wymaga uprawnień administratora</small></div>
          <label>Dostawca<select required value={linkRuleForm.providerId} onChange={event => {
            const provider = providerCatalog.find(item => item.providerId === event.target.value);
            setLinkRuleForm(current => ({...current,providerId:event.target.value,programId:provider?.programs?.[0]?.programId || ""}));
          }}><option value="">Wybierz dostawcę</option>{providerCatalog.map(provider=><option key={provider.providerId} value={provider.providerId}>{provider.providerName}</option>)}</select></label>
          <label>Program<select required value={linkRuleForm.programId} onChange={event=>setLinkRuleForm({...linkRuleForm,programId:event.target.value})}><option value="">Wybierz program</option>{(providerCatalog.find(item=>item.providerId===linkRuleForm.providerId)?.programs || []).map(program=><option key={program.programId} value={program.programId}>{program.programName}</option>)}</select></label>
          <label>Dozwolone domeny<textarea required rows="2" maxLength="4000" value={linkRuleForm.allowedHosts} onChange={event=>setLinkRuleForm({...linkRuleForm,allowedHosts:event.target.value})} placeholder={"ref.example.com\nwww.example.com"}/><small>Dokładne hosty, bez wildcardów i bez https://. Jedna domena w wierszu.</small></label>
          <label>Dozwolone ścieżki<textarea required rows="2" maxLength="4000" value={linkRuleForm.allowedPathPrefixes} onChange={event=>setLinkRuleForm({...linkRuleForm,allowedPathPrefixes:event.target.value})} placeholder={"/invite"}/><small>Granice segmentów ścieżki są sprawdzane dokładnie.</small></label>
          <label>Wymagane parametry URL<textarea rows="2" maxLength="4000" value={linkRuleForm.requiredQueryKeys} onChange={event=>setLinkRuleForm({...linkRuleForm,requiredQueryKeys:event.target.value})} placeholder={"ref\ncode"}/></label>
          <label>Wymagane ścieżki referral<textarea rows="2" maxLength="4000" value={linkRuleForm.requiredPathPrefixes} onChange={event=>setLinkRuleForm({...linkRuleForm,requiredPathPrefixes:event.target.value})} placeholder={"/referral\n/invite"}/></label>
          <div className="link-rule-toggles">
            <label><input type="checkbox" checked={linkRuleForm.allowHostOnly} onChange={event=>setLinkRuleForm({...linkRuleForm,allowHostOnly:event.target.checked})}/> Dopuszczaj samą domenę jako sygnał referral</label>
            <label><input type="checkbox" checked={linkRuleForm.allowCodeOnly} onChange={event=>setLinkRuleForm({...linkRuleForm,allowCodeOnly:event.target.checked})}/> Dopuszczaj polecenia zawierające wyłącznie kod</label>
          </div>
          <label>Notatka administratora<textarea rows="2" maxLength="2000" value={linkRuleForm.adminNotes} onChange={event=>setLinkRuleForm({...linkRuleForm,adminNotes:event.target.value})} placeholder="Źródło potwierdzenia reguły, warunki programu…"/></label>
          <div className="exchange-actions"><button className="form-submit" disabled={busy || !linkRuleForm.providerId || !linkRuleForm.programId || !linkRuleForm.allowedHosts.trim() || !linkRuleForm.allowedPathPrefixes.trim()}>{busy ? "Zapisuję…" : "Zatwierdź nową wersję reguły →"}</button></div>
        </form>
        <div className="link-rule-list">
          <div className="abuse-panel-heading"><div><p className="market-kicker">REJESTR REGUŁ</p><h3>Wersje i zatwierdzenia</h3></div><span>{linkRules.length} wpisów</span></div>
          {linkRules.length ? linkRules.map(rule=><article className="exchange-card link-rule-card" key={rule.ruleId}>
            <div className="exchange-main"><div><span className="exchange-role">{rule.providerName} · {rule.programName}</span><h3>Wersja {rule.ruleVersion}</h3><p>{(rule.allowedHosts || []).join(", ")} · {(rule.allowedPathPrefixes || []).join(", ")}</p></div><span className={"exchange-status " + (rule.status === "active" ? "status-active" : "status-closed")}>{rule.status === "active" ? "Aktywna" : "Archiwalna"}</span></div>
            <p><b>Wymagane parametry:</b> {(rule.requiredQueryKeys || []).join(", ") || "brak"} · <b>Wymagane ścieżki:</b> {(rule.requiredPathPrefixes || []).join(", ") || "brak"}</p>
            <small className="form-note">Zatwierdzono: {rule.approvedAt ? new Date(rule.approvedAt).toLocaleString("pl-PL") : "—"}{rule.adminNotes ? " · " + rule.adminNotes : ""}</small>
          </article>) : <div className="empty-state"><h3>Brak zatwierdzonych reguł</h3><p>Dodaj pierwszą regułę, aby linki danego programu mogły przejść automatyczną weryfikację.</p></div>}
        </div>
      </div>}
      {activeTab === "provider-admin" && adminAccess && <div className="market-section">
        <div className="section-heading"><div><p className="market-kicker">ADMINISTRACJA · KATALOG</p><h2>Propozycje nowych dostawców</h2><p>Żaden dostawca nie trafia do publicznego katalogu bez ręcznej decyzji administratora.</p></div><button className="outline-button" disabled={busy} onClick={()=>task(refreshAdminProviderProposals,"Kolejka odświeżona.")}>↻ Odśwież</button></div>
        <label>Notatka do decyzji<textarea rows="2" maxLength="2000" value={proposalReviewNote} onChange={e=>setProposalReviewNote(e.target.value)} placeholder="Uzasadnienie, warunki do poprawy lub powód odrzucenia…"/></label>
        {adminProviderProposals.length ? <div className="exchange-list">{adminProviderProposals.map(p=><article className="exchange-card" key={p.proposalId}>
          <div className="exchange-main"><div><span className="exchange-role">ZGŁOSIŁ: @{p.submitterHandle}</span><h3>{p.providerName} · {p.programName}</h3><p>{p.providerCategory} · {p.officialWebsite} · {Array.isArray(p.countryCodes)?p.countryCodes.join(", "):""}</p></div><span className="exchange-status">{p.status === "needs_changes" ? "Wymaga uzupełnienia" : "Oczekuje"}</span></div>
          <p><b>Opis firmy:</b> {p.companyDescription}</p><p><b>Mechanika referral:</b> {p.referralMechanics}</p><p><b>Warunki:</b> {p.eligibilityAndConditions}</p>
          <p><b>Nagrody i rynki:</b> {Array.isArray(p.rewardDetails) ? p.rewardDetails.map(m=>m.countryCode+" · "+m.currency+" · "+m.rewardType+" · "+m.rewardDescription).join(" | ") : "—"}</p>
          {safeExternalHref(p.termsUrl) && <p><a href={safeExternalHref(p.termsUrl)} target="_blank" rel="noopener noreferrer">Regulamin ↗</a></p>}
          {Array.isArray(p.evidenceUrls) && p.evidenceUrls.map(url=>safeExternalHref(url) && <p key={url}><a href={safeExternalHref(url)} target="_blank" rel="noopener noreferrer">Źródło ↗</a></p>)}
          <div className="exchange-actions"><button disabled={busy} onClick={()=>reviewProviderProposal(p.proposalId,"approve")}>Zatwierdź i dodaj do katalogu</button><button className="outline-button" disabled={busy} onClick={()=>reviewProviderProposal(p.proposalId,"needs_changes")}>Poproś o poprawki</button><button className="danger-button" disabled={busy} onClick={()=>reviewProviderProposal(p.proposalId,"reject")}>Odrzuć</button></div>
        </article>)}</div> : <div className="empty-state"><h3>Brak oczekujących propozycji</h3><p>Nowe zgłoszenia pojawią się tutaj po wysłaniu przez użytkowników.</p></div>}
      </div>}
      {activeTab === "admin" && adminAccess && <div className="market-section abuse-admin">
        <div className="section-heading">
          <div><p className="market-kicker">ADMINISTRACJA · TRUST & SAFETY</p><h2>Centrum antyfraudowe</h2><p>Analiza sygnałów ryzyka, powiązań kont i ręczna obsługa przypadków. Żaden pojedynczy sygnał IP nie blokuje konta.</p></div>
          <button className="outline-button" disabled={busy} onClick={() => task(() => refreshAdminData(), "Dane antyfraudowe odświeżone.")}>↻ Odśwież</button>
        </div>
        {adminOverview && <div className="abuse-stats">
          <div><small>WSZYSTKIE KONTA</small><b>{adminOverview.totalAccounts}</b><span>{adminOverview.activeAccounts} aktywnych</span></div>
          <div><small>OCENIONE KONTA</small><b>{adminOverview.assessedAccounts}</b><span>{adminOverview.reviewCounts?.unreviewed || 0} do sprawdzenia</span></div>
          <div><small>REVIEW</small><b>{adminOverview.riskCounts?.review || 0}</b><span>podwyższone ryzyko</span></div>
          <div><small>STEP-UP</small><b>{adminOverview.riskCounts?.step_up || 0}</b><span>wymagana dodatkowa weryfikacja</span></div>
        </div>}
        <div className="abuse-admin-grid">
          <section className="abuse-panel">
            <div className="abuse-panel-heading"><div><p className="market-kicker">KOLEJKA</p><h3>Kontrola ryzyka</h3></div><span>{riskAccounts.length} wyników</span></div>
            <div className="abuse-filters">
              <label>Poziom ryzyka<select value={riskFilters.riskLevel} onChange={e => { const next={...riskFilters,riskLevel:e.target.value}; setRiskFilters(next); refreshAdminData(next).catch(e=>setError(e.message)); }}><option value="">Wszystkie</option><option value="elevated">Podwyższone i wysokie</option><option value="low">Niskie</option><option value="review">Review</option><option value="step_up">Step-up</option></select></label>
              <label>Status sprawy<select value={riskFilters.reviewStatus} onChange={e => { const next={...riskFilters,reviewStatus:e.target.value}; setRiskFilters(next); refreshAdminData(next).catch(e=>setError(e.message)); }}><option value="">Wszystkie</option><option value="unreviewed">Do sprawdzenia</option><option value="reviewed">Sprawdzone</option><option value="false_positive">Fałszywy alarm</option><option value="escalated">Eskalowane</option></select></label>
            </div>
            {riskAccounts.length ? <div className="abuse-account-list">{riskAccounts.map(account => <button type="button" className={selectedRiskAccount?.accountId === account.accountId ? "abuse-account selected" : "abuse-account"} key={account.accountId} onClick={() => openRiskHistory(account).catch(e=>setError(e.message))}>
              <span className="abuse-account-main"><b>@{account.handle}</b><small>{account.displayName} · {account.accountStatus}</small></span>
              <span className={"risk-pill risk-"+account.riskLevel}>{account.riskLevel === "step_up" ? "STEP-UP" : account.riskLevel.toUpperCase()}</span>
              <strong>{account.riskScore}/100</strong>
            </button>)}</div> : <div className="abuse-empty">Brak kont dla wybranych filtrów. Nowe oceny pojawią się po zarejestrowaniu aktywności API.</div>}
          </section>
          <section className="abuse-panel abuse-detail">
            {selectedRiskAccount ? <>
              <div className="abuse-panel-heading"><div><p className="market-kicker">SZCZEGÓŁY KONTA</p><h3>@{selectedRiskAccount.handle}</h3></div><span className={"risk-pill risk-"+selectedRiskAccount.riskLevel}>{selectedRiskAccount.riskLevel}</span></div>
              <div className="abuse-score"><b>{selectedRiskAccount.riskScore}</b><span>/100 · wynik ryzyka</span></div>
              <div className="abuse-reasons"><b>Wykryte sygnały</b>
                {Array.isArray(selectedRiskAccount.signals?.reasons) && selectedRiskAccount.signals.reasons.length
                  ? selectedRiskAccount.signals.reasons.map(reason => <span key={reason}>{reason.replaceAll("_"," ")}</span>)
                  : <span>Brak aktywnych sygnałów w zapisanej ocenie.</span>}
                <small>Wspólne IP: {selectedRiskAccount.signals?.sharedIpAccounts1h ?? 1} kont / 1h · {selectedRiskAccount.signals?.sharedIpAccounts24h ?? 1} / 24h · {selectedRiskAccount.signals?.sharedIpAccounts7d ?? 1} / 7 dni</small>
              </div>
              <div className="abuse-related"><b>Powiązane konta (wspólne IP)</b>
                {selectedRiskAccount.relatedAccounts?.length ? selectedRiskAccount.relatedAccounts.map(rel => <div key={rel.accountId}><span>@{rel.handle}</span><small>{rel.exchangeCount} wspólnych wymian{rel.reciprocal ? " · wzajemne" : ""}</small></div>) : <span className="abuse-muted">Brak wykrytych powiązań.</span>}
              </div>
              <div className="abuse-history"><b>Historia ocen</b>
                {riskHistory.length ? riskHistory.slice(0,8).map((item,i) => <div key={i}><span>{new Date(item.evaluatedAt).toLocaleString("pl-PL")}</span><b>{item.riskLevel} · {item.riskScore}/100</b></div>) : <small>Brak wcześniejszych ocen.</small>}
              </div>
              <label className="abuse-note">Notatka administratora<textarea rows="2" maxLength="1000" value={reviewNote} onChange={e=>setReviewNote(e.target.value)} placeholder="Uzasadnienie decyzji lub dalsze kroki…"/></label>
              <div className="abuse-review-actions">
                <button disabled={busy} onClick={() => reviewAccount(selectedRiskAccount.accountId,"reviewed")}>Oznacz sprawdzone</button>
                <button className="outline-button" disabled={busy} onClick={() => reviewAccount(selectedRiskAccount.accountId,"false_positive")}>Fałszywy alarm</button>
                <button className="danger-button" disabled={busy} onClick={() => reviewAccount(selectedRiskAccount.accountId,"escalated")}>Eskaluj</button>
                <button className="text-button" disabled={busy} onClick={() => reviewAccount(selectedRiskAccount.accountId,"unreviewed")}>Cofnij status</button>
              </div>
            </> : <div className="abuse-empty">Wybierz konto z kolejki, aby zobaczyć sygnały, powiązania i historię ocen.</div>}
          </section>
        </div>
        <section className="abuse-panel abuse-config">
          <div className="abuse-panel-heading"><div><p className="market-kicker">KONFIGURACJA</p><h3>Progi wykrywania współdzielonego IP</h3></div><span>Bez automatycznych blokad</span></div>
          <form onSubmit={saveAdminConfig}>
            <div className="abuse-threshold-grid">
              {[["1h","review_accounts_1h","step_up_accounts_1h"],["24h","review_accounts_24h","step_up_accounts_24h"],["7d","review_accounts_7d","step_up_accounts_7d"]].map(([label,reviewKey,stepKey]) => <div key={label}>
                <b>{label}</b>
                <label>Review<input type="number" min="2" max="1000" required value={adminConfig[reviewKey]} onChange={e=>setAdminConfig({...adminConfig,[reviewKey]:Number(e.target.value)})}/></label>
                <label>Step-up<input type="number" min="3" max="1000" required value={adminConfig[stepKey]} onChange={e=>setAdminConfig({...adminConfig,[stepKey]:Number(e.target.value)})}/></label>
              </div>)}
            </div>
            <button className="form-submit" disabled={busy}>Zapisz progi</button>
            <small className="form-note">Liczba różnych kont skojarzonych z tym samym skrótem HMAC. Progi dotyczą okien 1h, 24h i 7 dni. Zmiany są zapisywane w dzienniku audytowym.</small>
          </form>
        </section>
        <section className="abuse-panel abuse-audit">
          <div className="abuse-panel-heading"><div><p className="market-kicker">AUDYT</p><h3>Ostatnie działania administratorów</h3></div></div>
          {adminAudit.length ? adminAudit.slice(0,12).map(entry => <div className="abuse-audit-row" key={entry.auditId}><span>{new Date(entry.createdAt).toLocaleString("pl-PL")}</span><b>{entry.action === "config.updated" ? "Zmiana progów" : "Zmiana statusu konta"}</b><small>@{entry.adminHandle}</small></div>) : <div className="abuse-empty">Brak działań administracyjnych.</div>}
        </section>
      </div>}
    </section>
    <footer className="market-footer"><span className="footer-brand">↗ REFERRAL EXCHANGE</span><div className="footer-benefits"><span>ϟ <b>Szybko</b></span><span>♢ <b>Bezpiecznie</b></span><span>♧ <b>W społeczności</b></span></div></footer>
  </main>;
}

createRoot(document.getElementById("root")).render(<App />);
