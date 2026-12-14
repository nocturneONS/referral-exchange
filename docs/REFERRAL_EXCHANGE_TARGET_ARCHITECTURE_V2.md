# Referral Exchange — architektura docelowa v2

Status: projekt docelowy po uzgodnieniach produktowych; dokument nie wdraża zmian w bazie ani aplikacji.

## 1. Definicja produktu

Referral Exchange ma dwie powierzchnie korzystające z tej samej, kanonicznej bazy referralów:

- **Katalog** — wolny, publiczny zbiór ofert. Odbiorca może otworzyć referral i skorzystać z niego bez zgłoszenia, negocjacji ani świadczenia wzajemnego.
- **Giełda** — spersonalizowana wyszukiwarka tych samych ofert, z mechanizmem wzajemnego dopasowania, zgłoszeń i transakcji dwustronnych.

Użytkownik nie publikuje ogłoszeń typu „wykonam Revolut”. Publikuje wyłącznie to, co rzeczywiście oferuje: „oferuję link polecający do Revolut”.

Właściciel oferty nie inicjuje kontaktu z potencjalnymi odbiorcami. To zainteresowany użytkownik znajduje ofertę — przez wyszukiwanie albo rekomendację systemu — i wysyła właścicielowi zgłoszenie z propozycją wzajemną.

## 2. My Referrals użytkownika

My Referrals jest publicznym wykazem referralów/programów użytkownika i pełni jednocześnie rolę filtra personalizującego wyniki.

### Reguła wykluczania

Jeżeli zalogowany użytkownik ma w My Referrals dostawcę, nie powinien otrzymywać ofert tego dostawcy ani w Katalogu, ani na Giełdzie.

Przykład: My Referrals zawiera Revolut, Wise i Binance. Wyniki obu powierzchni nie zwracają ofert Revolut, Wise ani Binance.

Reguły dostępu:

| Odbiorca | Katalog | Giełda |
|---|---|---|
| Niezalogowany | Wszystkie aktywne oferty | Wszystkie aktywne oferty |
| Zalogowany, pusta My Referrals | Wszystkie aktywne oferty | Wszystkie aktywne oferty |
| Zalogowany, My Referrals zawiera Revolut/Wise/Binance | Bez tych dostawców | Bez tych dostawców |

Wykluczenie jest liczone po kanonicznym `provider_id`, a nie po nazwie wyświetlanej ani luźnym dopasowaniu tekstowym. Obejmuje wszystkie programy i warianty rynkowe danego dostawcy.

Obecność dostawcy w My Referrals powinna wykluczać go niezależnie od tego, czy konkretny wpis jest aktualnie opublikowany, wstrzymany lub oczekuje na moderację. Zmiana widoczności oferty nie powinna przypadkowo sprawiać, że system zacznie proponować użytkownikowi program, w którym już uczestniczy.

### Backend — obowiązkowe filtrowanie

Filtrowanie musi nastąpić w zapytaniu backendowym do PostgreSQL, przed paginacją i przed zwróceniem odpowiedzi API.

Wzorzec logiczny:

```sql
-- Pseudokod: account_referral_provider_memberships to docelowy zbiór
-- dostawców obecnych w My Referrals danego konta.
AND (
  $viewer_account_id IS NULL
  OR NOT EXISTS (
    SELECT 1
    FROM account_referral_provider_memberships mine
    WHERE mine.account_id = $viewer_account_id
      AND mine.provider_id = offer.provider_id
  )
)
```

Nie wolno pobierać wszystkich ofert i ukrywać niedozwolonych wyników w React/CSS/JavaScript. Wykluczone rekordy nie mogą znaleźć się w payloadzie odpowiedzi.

Tożsamość odbiorcy pochodzi wyłącznie ze zweryfikowanego tokenu po stronie serwera. API nie przyjmuje `account_id` użytkownika jako parametru query ani z JSON. Jeżeli klient przesyła token, ale jest on nieprawidłowy lub wygasł, API zwraca błąd autoryzacji — nie przechodzi po cichu w tryb anonimowy.

Odpowiedzi spersonalizowane muszą mieć prywatną politykę cache (co najmniej `Cache-Control: private, no-store`), aby wspólny cache nie ujawnił wyników jednego konta innemu.

## 3. Katalog

Katalog pokazuje wszystkie aktywne, opublikowane referral listings z wyjątkiem dostawców znajdujących się w My Referrals zalogowanego odbiorcy.

- Użytkownik anonimowy widzi wszystkie oferty.
- Zalogowany z pustą My Referralsą widzi wszystkie oferty.
- Zalogowany z niepustą My Referralsą nie widzi ofert dostawców już obecnych w jego My Referrals.
- Kliknięcie oferty katalogowej pozwala skorzystać z linku bez tworzenia zgłoszenia i bez transakcji wymiany.
- Katalog ma wyszukiwanie, filtry, sortowanie i paginację po stronie serwera.

Katalog nie wymaga wzajemnej propozycji. Jest wolnym kanałem korzystania z referralów.

## 4. Giełda

Giełda korzysta z tej samej kanonicznej oferty i stosuje ten sam podstawowy filtr My Referrals co Katalog. Dodatkowo udostępnia mechanizm wzajemnego dopasowania.

### Przykład

- Adam publikuje referral Revolut.
- Ewa nie ma Revoluta, więc oferta może znaleźć się w jej wynikach.
- My Referrals Ewy zawiera OKX i Coinbase.
- My Referrals Adama nie zawiera OKX ani Coinbase.
- System może pokazać Ewie ofertę Adama jako potencjalne dopasowanie i wskazać OKX/Coinbase jako możliwe propozycje wzajemne.
- Ewa wybiera OKX i wysyła Adamowi zgłoszenie.
- Adam otrzymuje zgłoszenie, widzi profil/My Referralsę Ewy i akceptuje albo odrzuca propozycję.

System nie wysyła automatycznych zaproszeń w imieniu Adama i nie inicjuje nachalnego kontaktu. System rekomenduje ofertę osobie potencjalnie zainteresowanej; to ona podejmuje decyzję o kontakcie.

### Warunek wzajemnego dopasowania

Dla oferty Adama dotyczącej dostawcy A, propozycja wzajemna Ewy musi wskazywać referral dostawcy B, którego Adam nie ma w swojej My Referrals.

W uproszczeniu:

- Ewa nie ma A;
- Adam oferuje A;
- Ewa posiada referral B;
- Adam nie ma B;
- Ewa może zaproponować B w zamian za A.

Brak My Referrals oznacza brak zbioru wykluczeń, więc użytkownik widzi wszystkie oferty. Nie oznacza to automatycznie, że istnieje wzajemne dopasowanie. Możliwość wysłania zgłoszenia wymiany musi zostać sprawdzona osobno; jeśli użytkownik nie ma żadnego referrala do zaoferowania, interfejs powinien jasno wskazać, że musi najpierw uzupełnić My Referralsę albo że nie ma obecnie propozycji wzajemnej.

### Wyszukiwarka giełdowa

Wyszukiwarka ma działać w całości po stronie serwera i obsługiwać:

- wyszukiwanie po nazwie dostawcy, programu i słowach kluczowych;
- kategorie;
- kraj/wariant rynkowy;
- filtry dostępności i zgodności;
- sortowanie (np. trafność dopasowania, najnowsze);
- paginację z całkowitą liczbą wyników;
- stabilny porządek z jednoznacznym tie-breakerem.

Najpierw stosujemy wszystkie warunki kwalifikacji i wykluczenia, potem sortowanie, a dopiero na końcu paginację. Licznik wyników musi uwzględniać te same warunki co lista.

Nie należy pobierać stałej pierwszej strony i filtrować jej lokalnie. Backend ma zwracać właściwą stronę spersonalizowanego zbioru.

## 5. Jeden kanoniczny referral, dwie powierzchnie

Obecny model ma dwa odrębne źródła:
- `public_referrals` — publiczny Katalog;
- `referral_offers` — oferty obecnego marketplace/Giełdy.

To powoduje podwójne tworzenie wpisów i rozdzielenie cyklu życia. Docelowo użytkownik dodaje referral do jednej My Referrals, a publikacja tego wpisu udostępnia go w odpowiednich powierzchniach. Katalog i Giełda nie mogą wymagać dwóch niezależnych rekordów tej samej oferty.

Proponowany podział logiczny:

1. **Provider/program catalog** — kanoniczni dostawcy, programy i warianty rynkowe.
2. **User referral/library entry** — wpis właściciela z dostawcą/programem/wariantem, opisem i zaszyfrowanym sekretem.
3. **Publication state** — stan moderacji i dostępności wpisu oraz jego ekspozycja w Katalogu/Giełdzie.
4. **Account provider membership projection** — zbiór `account_id + provider_id` wyliczony z My Referrals lub utrzymywany transakcyjnie, używany do wydajnego wykluczania.
5. **Exchange proposal** — zgłoszenie odbiorcy do konkretnej oferty z wybraną propozycją własnego referrala.
6. **Exchange + exchange legs** — transakcja i dwa niezależne zadania realizacji.

Nazwy tabel są robocze. Ostateczne nazwy i migracje zostaną ustalone po porównaniu wszystkich zależności, uprawnień i danych istniejących tabel.

## 6. Transakcja dwustronna

Transakcja nie może być przypisana do jednego referrala. Musi mieć dwie strony/świadczenia:

- noga A: Ewa wykonuje referral Adama (np. Revolut);
- noga B: Adam wykonuje referral Ewy (np. OKX).

Każda noga ma własny referral, wykonawcę, beneficjenta, status i potwierdzenie. Cała transakcja otrzymuje status DONE dopiero po spełnieniu obu uzgodnionych nóg i potwierdzeniu przez obie strony. Spór lub anulowanie jednej nogi musi być widoczne na poziomie całej transakcji.

Właściciel oferty może zaakceptować albo odrzucić zgłoszenie. Akceptacja zamraża wybrane warunki i konkretne dwa referrale, aby późniejsza edycja My Referrals nie zmieniła historii transakcji.

## 7. Audyt obecnego stanu

Audyt wykonano na gałęzi `feature/marketplace-http-api-v1`, HEAD `c2f8dbce5cd98366100b285d1a2f959be35b12c8`, oraz dedykowanej gałęzi testowej Neon `referral-exchange-e2e-20261211`. PR #1 pozostaje otwarty i nie został scalony.

### Obserwacje z kodu

- `PublicDirectory.jsx` używa `/v1/directory/referrals` i zarządza wpisami w `public_referrals`.
- `public-referral-directory-api.ts` listuje `public_referrals`; endpoint listy nie rozwiązuje tożsamości zalogowanego odbiorcy i nie stosuje filtra My Referrals.
- `marketplace.jsx` pobiera Giełdę przez `/v1/offers`, a następnie filtruje wyszukiwanie/kategorie w pamięci przeglądarki.
- `marketplace-http-api.ts` udostępnia publiczne `GET /v1/offers` bez opcjonalnego rozpoznania użytkownika.
- `PostgresMarketplaceService.listActiveOffers` czyta `referral_offers` i obsługuje program, limit oraz offset, ale nie stosuje personalizacji ani filtra My Referrals.
- UI pobiera obecnie stałą stronę ofert i nie ma kompletnej serwerowej paginacji wyszukiwarki Giełdy.
- My Referrals jako odrębny model konta nie występuje w obecnym schemacie.

### Obserwacje z testowej bazy

W chwili audytu gałąź E2E zawierała 8 kont, 8 rekordów `referral_offers`, 0 rekordów `public_referrals`, 4 programy/dostawców i 6 wymian. Są to wyłącznie liczniki; nie analizowano ani nie ujawniano danych osobowych kont.

### Wniosek

Obecna implementacja nie realizuje jeszcze docelowego modelu Katalog + Giełda. Największym problemem nie jest pojedynczy filtr, lecz rozdzielenie dwóch źródeł referralów i brak wspólnej My Referrals. Próba dopisania dwóch niezależnych filtrów do obecnych endpointów utrwaliłaby duplikację.

## 8. Bezpieczeństwo i prywatność

- Personalizacja wyłącznie po stronie backendu i w SQL z parametrami.
- Identyfikator konta tylko z uwierzytelnionej tożsamości.
- Brak ujawniania wykluczonych rekordów w payloadzie.
- Brak cache współdzielonego dla wyników spersonalizowanych.
- Sekrety referralowe nadal są szyfrowane w bazie.
- Opublikowany wpis widoczny w Katalogu udostępnia link publicznie, bez zgłoszenia i bez logowania. Ponieważ ten sam wpis pojawia się na Giełdzie, link nie może być traktowany jako sekret dostępny wyłącznie po akceptacji wymiany. Giełda chroni zgłoszenia, propozycje wzajemne i dane transakcji, ale nie daje wyłączności na publicznie opublikowany link.
- Ewentualny wpis przeznaczony wyłącznie do wymiany, bez publicznego linku w Katalogu, wymagałby osobnej decyzji o zakresie publikacji; nie jest częścią podstawowego, uzgodnionego przepływu.
- Testy obejmują obejścia filtrów, nieprawidłowy token, SQL injection, manipulację parametrami, paginację i wyścigi zmian statusów.

## 9. Plan migracji — bez destrukcyjnych kroków na początku

1. **Model i kontrakty** — zatwierdzić encje, statusy, zasady widoczności sekretów i relację My Referrals z dostawcą.
2. **Migracja addytywna** — dodać docelowy model My Referrals/publikacji i indeksy bez usuwania starych tabel.
3. **Backfill i uzgodnienie danych** — przygotować mapowanie `public_referrals` oraz `referral_offers` do kanonicznych wpisów, wykryć duplikaty i konflikty; niczego nie usuwać automatycznie.
4. **Backend w trybie testowym** — dodać wspólny serwerowy query service dla Katalogu i Giełdy, z opcjonalną zweryfikowaną tożsamością, wykluczeniami, filtrami, sortowaniem i paginacją.
5. **Silnik wzajemnego dopasowania** — dodać sprawdzanie, czy odbiorca ma referral, którego właściciel oferty nie ma.
6. **Dwustronne propozycje i transakcje** — powiązać dwie konkretne nogi wymiany i ich potwierdzenia.
7. **Frontend** — przełączyć Katalog i Giełdę na wspólne API; usunąć lokalne filtrowanie wyników jako źródło prawdy.
8. **Testy E2E i porównanie** — porównać wyniki starego i nowego modelu, przeprowadzić scenariusze anonimowy/pusta My Referrals/pełna My Referrals, testy dwóch kont i regresje bezpieczeństwa.
9. **Dopiero po akceptacji** — plan wycofania starych tabel/endpointów. Żadna tabela ani dane nie są usuwane w ramach pierwszej migracji.

## 10. Kryteria akceptacji

1. Anonimowy użytkownik widzi wszystkie aktywne opublikowane referral listings.
2. Zalogowany użytkownik z pustą My Referralsą widzi ten sam zbiór.
3. Zalogowany użytkownik z Revolut/Wise/Binance w My Referrals nie otrzymuje ofert tych dostawców ani w Katalogu, ani na Giełdzie.
4. Wykluczenie działa po `provider_id` dla wszystkich programów i wariantów rynkowych.
5. Wykluczone oferty nie występują w odpowiedzi HTTP — nie są jedynie ukryte w interfejsie.
6. Filtry, sortowanie, licznik i paginacja działają na tym samym spersonalizowanym zbiorze.
7. Giełda nie pokazuje własnych ofert użytkownika jako możliwości zgłoszenia.
8. Zgłoszenie wymiany wskazuje konkretny referral oferowany przez zgłaszającego i konkretny referral właściciela oferty.
9. Właściciel oferty inicjuje publikację i czeka; zainteresowany odbiorca inicjuje kontakt.
10. Katalog pozwala skorzystać z referral linku bez zgłoszenia i bez transakcji.
11. Transakcja jest zakończona dopiero po realizacji obu nóg.
12. Wszystkie migracje początkowe są addytywne i odwracalne; brak automatycznego usuwania starych rekordów.

## 12. Status implementacji — 2026-12-14

Pierwszy etap wdrożenia serwerowego filtra My Referrals został dodany na gałęzi roboczej:

- Migracja addytywna `019_my_referrals_provider_memberships.sql` tworzy widok `account_referral_provider_memberships` oraz indeksy wspierające wyszukiwanie po właścicielu i dostawcy.
- Widok obejmuje wpisy użytkownika z obecnych `referral_offers` i `public_referrals`, niezależnie od statusu wpisu. Dzięki temu przejściowy filtr nie gubi danych z żadnego z dotychczasowych źródeł.
- `GET /v1/offers` i `GET /v1/directory/referrals` przyjmują opcjonalny zweryfikowany bearer token. Bez tokenu zachowują publiczny dostęp do pełnego zbioru; z tokenem wykluczają dostawców obecnych w My Referrals.
- Bezpośredni endpoint szczegółów Katalogu stosuje identyczny filtr, aby nie dało się ominąć go przez ręczne wywołanie URL.
- Nieprawidłowy token nie powoduje przejścia w tryb anonimowy. Klient nie przesyła identyfikatora konta.
- Klient dołącza token tylko wtedy, gdy istnieje sesja, a listy odświeżają się po zalogowaniu/wylogowaniu.
- Dodano testy kontraktów API i test integracyjny sprawdzający wykluczenie po wpisie draft w `referral_offers` oraz po wpisie oczekującym w `public_referrals`.

**Aktualny stan granicy migracji:** migracja 019 nadal zapewnia przejściową projekcję członkostwa dostawców, a migracja 020 dodała kanoniczny model bez usuwania starych tabel. Na testowej gałęzi Neon `referral-exchange-e2e-20261211` utworzono 8 wpisów kanonicznych, 8 mapowań źródłowych i 8 opcjonalnych listingów Giełdy; liczba nierozwiązanych problemów backfillu wynosi 0. Wszystkie 6 istniejących wymian zachowało powiązanie ze starym `offer_id`. Widok członkostwa zwraca 6 relacji dostawca-konto, a rola `referral_exchange_app_test` ma dostęp SELECT do nowych tabel i widoku. W danych testowych 6 starych ofert nie ma wariantu rynku, a jedna nie ma zaszyfrowanego linku ani kodu; zostały zachowane jako `legacy_unverified`, bez wymuszania brakujących pól i bez automatycznej publikacji w Katalogu. W rejestrze reguł URL nie ma jeszcze aktywnych reguł, więc automatyczna walidacja i publikacja nie są jeszcze uruchomione.

Testowy Worker `referral-exchange-api-test` został wdrożony z kodem z commita `d260f062a5bcc7fc9a160824f31b3de975ebd898`. Smoke testy HTTP zakończyły się sukcesem: `/healthz`, anonimowe `GET /v1/offers` i `GET /v1/directory/referrals` zwróciły HTTP 200, a CORS preflight HTTP 204. Po wdrożeniu potwierdzono zachowanie wszystkich sześciu bindingów, w tym sekretów, klucza szyfrowania i Hyperdrive. Produkcja nie została zmieniona. Test HTTP dla spersonalizowanego filtrowania z prawidłowym tokenem użytkownika oraz przełączenie handlerów na kanoniczne wpisy pozostają do wykonania.

## 13. Uzgodnione decyzje i jedna kwestia do doprecyzowania

- Jedna pozycja referralowa jest źródłem danych dla Katalogu i Giełdy; nie tworzymy dwóch niezależnych wpisów.
- Domyślny przepływ: aktywny, zatwierdzony wpis My Referrals jest widoczny w Katalogu i Giełdzie. Wstrzymany, zamknięty lub niezatwierdzony wpis nie jest oferowany.
- Cała My Referrals jest publicznie widoczna. Dla opublikowanych wpisów Katalog udostępnia link bezpośrednio; ten sam link jest zatem publiczny również wtedy, gdy oferta pojawia się na Giełdzie.
- Wykluczenie jest na poziomie kanonicznego dostawcy (`provider_id`) i obejmuje wszystkie programy oraz warianty rynkowe tego dostawcy.

Do doprecyzowania pozostaje wyłącznie zachowanie przy pustej My Referrals: użytkownik widzi wszystkie oferty (zgodnie z ustaloną regułą), ale nie ma jeszcze własnego referrala, który mógłby zaproponować w zamian. Domyślna propozycja UX w tym dokumencie: pozwolić mu przeglądać Giełdę, a przy próbie zgłoszenia jasno poprosić o dodanie przynajmniej jednego referrala do My Referrals.


## 14. Uzgodniony przepływ dodawania i automatyczna weryfikacja — 2026-12-14

### Jeden przepływ: Dodaj link → My Referrals → Katalog → opcjonalnie Giełda

- Użytkownik korzysta z jednego formularza **Dodaj link**. Nie ma osobnego formularza tworzącego ofertę bezpośrednio na Giełdzie.
- Po zapisaniu powstaje jeden kanoniczny wpis użytkownika. Wpis jest od razu widoczny właścicielowi w **My Referrals**, razem ze statusem walidacji.
- Po pozytywnej automatycznej weryfikacji wpis jest automatycznie publikowany w **Katalogu** — bez oczekiwania na ręczną moderację administratora.
- Wynik niejednoznaczny otrzymuje status wymagający sprawdzenia i nie jest publicznie publikowany do czasu rozstrzygnięcia. Link niezgodny z regułami jest odrzucany.
- Z poziomu My Referrals właściciel może edytować lub usunąć wpis oraz opcjonalnie wybrać **Wystaw na giełdę**.
- Giełda jest opcjonalną publikacją istniejącego wpisu. Właściciel wybiera jeden z trybów:
  1. **Oczekuję propozycji** — dopuszcza propozycje wzajemne bez ograniczania ich do ręcznie wskazanych dostawców.
  2. **Wybieram dostawców** — wskazuje dostawców, których jest gotów wykonać w ramach wymiany.
- Właściciel może później edytować warunki wystawienia, wstrzymać je, wznowić lub wycofać wpis z Giełdy. Wycofanie z Giełdy nie usuwa wpisu z My Referrals ani z Katalogu.
- Wpis może istnieć w My Referrals i Katalogu bez wystawienia na Giełdzie. Wpis nie może istnieć wyłącznie na Giełdzie bez kanonicznego rekordu My Referrals.

### Rejestr dostawców i zaufane wzorce referral linków

Dla każdego dostawcy utrzymujemy zarządzany przez administratora rejestr reguł walidacji. Reguły nie mogą być definiowane przez użytkownika dodającego link.

Rejestr powinien zawierać co najmniej:
- kanoniczny **provider_id** i identyfikator programu;
- zatwierdzone domeny i subdomeny (dopasowanie dokładne, bez niebezpiecznego dopasowania typu contains);
- dozwolone schematy URL, ścieżki i wzorce parametrów;
- wymagane cechy referral URL, np. kod, identyfikator kampanii lub parametr polecający;
- przykładowy, zatwierdzony URL albo wzorzec z placeholderami — bez prywatnych kodów użytkowników;
- wersję reguł, źródło zatwierdzenia, datę i administratora zatwierdzającego.

Przykładowy link dostawcy służy jako wzorzec struktury, nie jako jedyny tekst do porównania. Walidator musi rozpoznać dozwolone warianty tego samego programu i odróżnić zwykły link do strony dostawcy od rzeczywistego linku polecającego.

### Etapy walidacji

1. **Walidacja formularza** — wymagane pola, długości, typy, kontrola znaków sterujących, spójność dostawcy/programu/rynku.
2. **Normalizacja URL** — parsowanie przez bezpieczny parser URL; wyłącznie HTTP/HTTPS; odrzucenie userinfo, niedozwolonych portów, błędnych hostów i niepoprawnego kodowania.
3. **Zgodność z regułą dostawcy** — dokładna domena, ścieżka, wymagane parametry i charakterystyczne elementy referral linku. Sprawdzamy również, czy URL nie wskazuje na innego dostawcę niż wybrany w formularzu.
4. **Ocena przekierowań, jeśli dany dostawca ich wymaga** — tylko kontrolowane przekierowania do jawnie dozwolonych domen, limit liczby przekierowań i timeout. Nie wolno wykonywać dowolnych żądań do adresów użytkownika; resolver musi chronić przed SSRF, dostępem do prywatnych adresów IP i DNS rebinding.
5. **Decyzja i audyt** — zapis wyniku, wersji reguł, bezpiecznego kodu przyczyny i czasu walidacji. Nie zapisujemy w logach pełnego referral URL ani jego prywatnych tokenów.

### Wyniki walidacji

| Status | Znaczenie | Publikacja |
|---|---|---|
| verified | URL i formularz zgodne z aktywną regułą dostawcy | Automatycznie w Katalogu |
| review_required | Reguła nie daje wystarczającej pewności lub pojawił się nieznany wariant | Wstrzymana do sprawdzenia |
| rejected | Domena, program lub struktura linku niezgodna z regułą albo wykryta manipulacja | Brak publikacji |

Walidacja jest wykonywana po stronie serwera. Frontend nie może sam oznaczyć linku jako zweryfikowanego ani zmienić statusu publikacji. Edycja URL lub dostawcy unieważnia poprzedni wynik i uruchamia walidację ponownie.

### Docelowe encje i relacje

- **referral_entries** — kanoniczny wpis właściciela, powiązany z dostawcą/programem, zawierający zaszyfrowany referral URL i stan walidacji/publikacji.
- **provider_referral_link_rules** — zatwierdzone, wersjonowane reguły i wzorce dla dostawców/programów.
- **referral_link_validation_events** — audyt kolejnych prób walidacji bez przechowywania wrażliwych pełnych URL.
- **marketplace_listings** — opcjonalna publikacja istniejącego referral_entries.id; przechowuje tryb open_to_proposals lub wanted_providers, status i warunki wystawienia.
- **marketplace_listing_wanted_providers** — dostawcy, których właściciel akceptuje jako świadczenie wzajemne.

Nazwy są propozycją do potwierdzenia w audycie schematu. Migracja musi być addytywna: najpierw nowe encje i mapowanie, następnie backfill i porównanie danych, dopiero po testach przełączenie API. Nie usuwamy ani nie nadpisujemy automatycznie istniejących public_referrals i referral_offers.

### Kryteria akceptacji nowego przepływu

1. Jeden formularz Dodaj link tworzy jeden kanoniczny rekord, widoczny właścicielowi w My Referrals.
2. Po pozytywnej walidacji wpis automatycznie trafia do Katalogu.
3. Link niezgodny z wzorcem dostawcy nie jest publikowany.
4. Niejednoznaczny link nie jest automatycznie odrzucany ani publikowany — trafia do sprawdzenia.
5. Użytkownik nie może sam zmienić reguł dostawcy ani wyniku walidacji.
6. Giełda nie przyjmuje samodzielnych wpisów; wystawienie zawsze wskazuje istniejący wpis My Referrals.
7. Oba tryby wystawienia działają, a lista oczekiwanych dostawców jest walidowana względem kanonicznego katalogu dostawców.
8. Wycofanie oferty z Giełdy nie usuwa wpisu z Katalogu ani My Referrals.
9. Edycja referral URL powoduje ponowną walidację przed dalszą publikacją.


## 15. Navbar — wariant zalogowany i gość

### Użytkownik zalogowany
Kolejność elementów nawigacji:
1. Wyróżniony przycisk **Dodaj** — otwiera jeden przepływ tworzenia wpisu My Referrals.
2. **Moje polecenia** — wspólny ekran zarządzania wpisami.
3. **Katalog**.
4. **Giełda**.
5. Przycisk wyszukiwarki z wyborem zakresu Katalog/Giełda.
6. **Powiadomienia** — lista aktualizacji i działań dotyczących wymian.
7. Przełącznik dark/light.
8. Avatar z dropdownem: konto, Moje polecenia, Moje wymiany, panel administratora (jeśli uprawniony), wylogowanie.

### Użytkownik niezalogowany
Kolejność:
1. Wyróżniony przycisk **Zarejestruj się**.
2. **Katalog**.
3. **Giełda**.
4. Przycisk wyszukiwarki z wyborem zakresu.
5. Przełącznik dark/light.
6. **Zaloguj się**.

Navbar ma układ responsywny: na mniejszych ekranach elementy nawigacyjne przewijają się poziomo, a wyszukiwarka i dropdowny pozostają dostępne. Elementy wymagające sesji nie są pokazywane gościowi.

### Status implementacji UI
- Wdrożono dwa warianty nawigacji zależne od sesji, przyciski Dodaj/Zarejestruj się, wyszukiwarkę z zakresem Katalog/Giełda, przełącznik motywu, panel powiadomień oparty na aktualnych wymianach oraz dropdown avatara.
- Ekran Moje polecenia agreguje przejściowo rekordy z obu starych źródeł i zachowuje ich dotychczasowe akcje. To jeden ekran zarządzania, ale backend nadal korzysta z dwóch źródeł do czasu zakończenia migracji API.
- Build obu wariantów GitHub Pages zakończył się sukcesem. Nie oznacza to jeszcze pełnego E2E testu wszystkich akcji menu.

### Granica automatycznej walidacji
Migracja 020 tworzy rejestr `provider_referral_link_rules` i audyt `referral_link_validation_events`, ale nie dodaje jeszcze aktywnych reguł ani endpointu walidacji. Do czasu zatwierdzenia reguł i wdrożenia serwerowego walidatora nowe wpisy nie mogą być oznaczane jako `verified` przez klienta ani automatycznie publikowane na podstawie samego formatu URL. Brak reguły powinien skutkować `review_required`, a nie fałszywym potwierdzeniem.
