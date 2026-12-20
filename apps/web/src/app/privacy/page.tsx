import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Privacy Policy — musica2cd",
  description:
    "Privacy Policy for the musica2cd Android app (com.mobulum.musica2cd) and web portal (musica2cd.mobulum.com). Free, open-source, no accounts, no ads, no tracking SDKs.",
};

export default function PrivacyPolicyPage() {
  return (
    <article className="mx-auto max-w-3xl space-y-10 text-sm leading-relaxed text-slate-200">
      <div className="space-y-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">Privacy Policy / Polityka prywatności</h1>
          <div className="flex gap-2 text-xs font-medium">
            <a href="#en" className="rounded-full border border-[var(--border)] px-3 py-1 text-slate-200 transition hover:border-[var(--accent)] hover:text-white">
              English
            </a>
            <a href="#pl" className="rounded-full border border-[var(--border)] px-3 py-1 text-slate-200 transition hover:border-[var(--accent)] hover:text-white">
              Polski
            </a>
          </div>
        </div>
        <p className="text-xs text-[var(--text-muted)]">
          Last updated / Ostatnia aktualizacja: <strong className="text-slate-200">December 20, 2026</strong> · Package ID:{" "}
          <code className="rounded bg-slate-900/70 px-1.5 py-0.5 text-xs text-sky-300">com.mobulum.musica2cd</code>
        </p>
        <p className="text-slate-300">
          This Privacy Policy applies to both the <strong>musica2cd</strong> Android application and the <strong>musica2cd</strong> web portal at{" "}
          <a href="https://musica2cd.mobulum.com/" className="text-[var(--accent)] underline hover:text-white">
            musica2cd.mobulum.com
          </a>
          .
        </p>
      </div>

      {/* ENGLISH */}
      <section id="en" className="scroll-mt-6 space-y-6 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8">
        <h2 className="border-b border-[var(--border)] pb-3 text-xl font-semibold text-white">Privacy Policy (English)</h2>

        <div className="space-y-2">
          <h3 className="text-base font-semibold text-white">1. Data Controller &amp; Contact</h3>
          <p className="text-slate-300">
            <strong>musica2cd</strong> (part of the open-source <strong>music-stream-match</strong> project)
          </p>
          <ul className="list-disc space-y-1 pl-5 text-slate-300">
            <li>
              Email:{" "}
              <a href="mailto:music-stream-match@mobulum.com" className="text-[var(--accent)] underline hover:text-white">
                music-stream-match@mobulum.com
              </a>
            </li>
            <li>
              Discord:{" "}
              <a href="https://discord.gg/mrGKWMSTs2" target="_blank" rel="noreferrer" className="text-[var(--accent)] underline hover:text-white">
                https://discord.gg/mrGKWMSTs2
              </a>
            </li>
            <li>
              GitHub:{" "}
              <a href="https://github.com/music-stream-match/musica2cd" target="_blank" rel="noreferrer" className="text-[var(--accent)] underline hover:text-white">
                https://github.com/music-stream-match/musica2cd
              </a>
            </li>
          </ul>
        </div>

        <div className="space-y-2">
          <h3 className="text-base font-semibold text-white">2. No Accounts, No Ads, No Tracking SDKs</h3>
          <p className="text-slate-300">
            musica2cd is free and open-source. We do <strong>not</strong> require account registration or login, do <strong>not</strong> display advertising, do{" "}
            <strong>not</strong> sell or share personal data for marketing, and do <strong>not</strong> embed third-party analytics or ad-tracking SDKs in the Android app or web
            portal.
          </p>
        </div>

        <div className="space-y-2">
          <h3 className="text-base font-semibold text-white">3. Camera Permission (Android App)</h3>
          <p className="text-slate-300">
            The Android app requests the <code className="rounded bg-slate-900/70 px-1.5 py-0.5 text-xs text-sky-300">CAMERA</code> permission solely when you use the built-in CD
            barcode scanner. Barcode detection runs <strong>strictly on-device</strong> using Google ML Kit Barcode Scanning. Camera images and video frames are{" "}
            <strong>never recorded, stored, or uploaded</strong> to any server. Only the decoded numeric barcode (EAN/UPC) is transmitted to{" "}
            <code className="rounded bg-slate-900/70 px-1.5 py-0.5 text-xs text-sky-300">api.musica2cd.mobulum.com</code> to look up official CD editions.
          </p>
        </div>

        <div className="space-y-2">
          <h3 className="text-base font-semibold text-white">4. Data Stored Locally on Your Device</h3>
          <p className="text-slate-300">The following data stays exclusively on your device (Room database and DataStore on Android, or browser storage on web):</p>
          <ul className="list-disc space-y-1 pl-5 text-slate-300">
            <li>Previous playlist analyses saved for offline viewing</li>
            <li>Recent album search and barcode scan history</li>
            <li>Your &ldquo;To buy&rdquo; shopping list and &ldquo;Owned&rdquo; CD collection</li>
            <li>App preferences (theme, language, optional Discogs fallback setting)</li>
          </ul>
          <p className="text-slate-300">
            You can delete individual items at any time or erase everything instantly via <strong>Settings → Clear All Saved Data</strong> (or by uninstalling the app / clearing
            browser data).
          </p>
        </div>

        <div className="space-y-2">
          <h3 className="text-base font-semibold text-white">5. Server Requests &amp; Temporary Caching</h3>
          <p className="text-slate-300">
            When you analyze a public playlist URL, search an album, or check an EAN/UPC barcode, your request is sent over HTTPS to{" "}
            <code className="rounded bg-slate-900/70 px-1.5 py-0.5 text-xs text-sky-300">api.musica2cd.mobulum.com</code> (routed through a Cloudflare Edge Worker).
            Generated playlist reports contain only public catalog metadata (tracks, albums, CD editions, barcodes) with no personally identifiable information and are cached
            temporarily (up to 30 days) for performance and shareable report links.
          </p>
        </div>

        <div className="space-y-2">
          <h3 className="text-base font-semibold text-white">6. Third-Party Services &amp; Infrastructure</h3>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs text-slate-300">
              <thead>
                <tr className="border-b border-[var(--border)] text-slate-400">
                  <th className="py-2 pr-4 font-semibold">Service</th>
                  <th className="py-2 pr-4 font-semibold">Purpose</th>
                  <th className="py-2 font-semibold">Privacy Policy</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]/60">
                <tr>
                  <td className="py-2 pr-4 font-medium text-white">Cloudflare</td>
                  <td className="py-2 pr-4">HTTPS termination, DDoS protection, edge proxy (standard transient HTTP logs)</td>
                  <td className="py-2">
                    <a href="https://www.cloudflare.com/privacypolicy/" target="_blank" rel="noreferrer" className="text-[var(--accent)] underline">
                      cloudflare.com/privacypolicy
                    </a>
                  </td>
                </tr>
                <tr>
                  <td className="py-2 pr-4 font-medium text-white">Google ML Kit</td>
                  <td className="py-2 pr-4">On-device barcode decoding (Android)</td>
                  <td className="py-2">
                    <a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer" className="text-[var(--accent)] underline">
                      policies.google.com/privacy
                    </a>
                  </td>
                </tr>
                <tr>
                  <td className="py-2 pr-4 font-medium text-white">Spotify / Tidal / Deezer / Apple Music</td>
                  <td className="py-2 pr-4">Server-side reading of public playlist metadata submitted by the user</td>
                  <td className="py-2">Provider&apos;s respective privacy policy</td>
                </tr>
                <tr>
                  <td className="py-2 pr-4 font-medium text-white">MusicBrainz (local mirror)</td>
                  <td className="py-2 pr-4">Official CD/SACD/SHM-CD catalog and barcode lookups (self-hosted mirror)</td>
                  <td className="py-2">
                    <a href="https://metabrainz.org/privacy" target="_blank" rel="noreferrer" className="text-[var(--accent)] underline">
                      metabrainz.org/privacy
                    </a>
                  </td>
                </tr>
                <tr>
                  <td className="py-2 pr-4 font-medium text-white">Discogs API (optional fallback)</td>
                  <td className="py-2 pr-4">Optional edition lookup when missing in MusicBrainz (toggleable in Settings)</td>
                  <td className="py-2">
                    <a href="https://www.discogs.com/privacy" target="_blank" rel="noreferrer" className="text-[var(--accent)] underline">
                      discogs.com/privacy
                    </a>
                  </td>
                </tr>
                <tr>
                  <td className="py-2 pr-4 font-medium text-white">genapire / api-musica</td>
                  <td className="py-2 pr-4">Related open music-genre and cross-platform metadata services</td>
                  <td className="py-2">mobulum.com</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div className="space-y-2">
          <h3 className="text-base font-semibold text-white">7. Data Retention &amp; Your Rights (GDPR)</h3>
          <p className="text-slate-300">
            Local data persists on your device until you clear or uninstall the app. Temporary server-cached playlist reports expire automatically after up to 30 days. Under GDPR
            and similar laws, you have the right to access, rectify, erase, or restrict processing of any personal data. Because we do not maintain user accounts or personal
            profiles, you can exercise full deletion directly inside the app via <strong>Settings → Clear All Saved Data</strong>, or contact us via email for any request.
          </p>
        </div>

        <div className="space-y-2">
          <h3 className="text-base font-semibold text-white">8. Children&apos;s Privacy</h3>
          <p className="text-slate-300">
            musica2cd is not directed at children under 16 and does not knowingly collect personal information from children.
          </p>
        </div>

        <div className="space-y-2">
          <h3 className="text-base font-semibold text-white">9. Changes to This Policy</h3>
          <p className="text-slate-300">
            We may update this Privacy Policy as the app evolves. Changes are reflected by the &ldquo;Last updated&rdquo; date above and tracked in our public GitHub repository.
          </p>
        </div>
      </section>

      {/* POLISH */}
      <section id="pl" className="scroll-mt-6 space-y-6 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8">
        <h2 className="border-b border-[var(--border)] pb-3 text-xl font-semibold text-white">Polityka prywatności (Polski)</h2>

        <div className="space-y-2">
          <h3 className="text-base font-semibold text-white">1. Administrator danych i kontakt</h3>
          <p className="text-slate-300">
            <strong>musica2cd</strong> (część otwartego projektu <strong>music-stream-match</strong>)
          </p>
          <ul className="list-disc space-y-1 pl-5 text-slate-300">
            <li>
              E-mail:{" "}
              <a href="mailto:music-stream-match@mobulum.com" className="text-[var(--accent)] underline hover:text-white">
                music-stream-match@mobulum.com
              </a>
            </li>
            <li>
              Discord:{" "}
              <a href="https://discord.gg/mrGKWMSTs2" target="_blank" rel="noreferrer" className="text-[var(--accent)] underline hover:text-white">
                https://discord.gg/mrGKWMSTs2
              </a>
            </li>
            <li>
              GitHub:{" "}
              <a href="https://github.com/music-stream-match/musica2cd" target="_blank" rel="noreferrer" className="text-[var(--accent)] underline hover:text-white">
                https://github.com/music-stream-match/musica2cd
              </a>
            </li>
          </ul>
        </div>

        <div className="space-y-2">
          <h3 className="text-base font-semibold text-white">2. Brak kont, reklam i śledzenia</h3>
          <p className="text-slate-300">
            Aplikacja musica2cd jest darmowa i open-source. <strong>Nie</strong> wymagamy rejestracji ani logowania, <strong>nie</strong> wyświetlamy reklam, <strong>nie</strong>{" "}
            sprzedajemy ani nie przekazujemy danych osobowych podmiotom trzecim w celach marketingowych oraz <strong>nie</strong> używamy zewnętrznych SDK analitycznych ani
            reklamowych.
          </p>
        </div>

        <div className="space-y-2">
          <h3 className="text-base font-semibold text-white">3. Uprawnienie do aparatu (aplikacja Android)</h3>
          <p className="text-slate-300">
            Aplikacja Android prosi o dostęp do aparatu (<code className="rounded bg-slate-900/70 px-1.5 py-0.5 text-xs text-sky-300">CAMERA</code>) wyłącznie podczas korzystania z
            wbudowanego skanera kodów kreskowych CD. Rozpoznawanie kodu odbywa się <strong>wyłącznie lokalnie na urządzeniu</strong> przy użyciu Google ML Kit Barcode Scanning.
            Zdjęcia i obraz z kamery <strong>nie są nigdy nagrywane, zapisywane ani wysyłane</strong> na żaden serwer. Do{" "}
            <code className="rounded bg-slate-900/70 px-1.5 py-0.5 text-xs text-sky-300">api.musica2cd.mobulum.com</code> wysyłany jest wyłącznie odczytany numer kodu kreskowego
            (EAN/UPC) w celu wyszukania oficjalnych wydań CD.
          </p>
        </div>

        <div className="space-y-2">
          <h3 className="text-base font-semibold text-white">4. Dane zapisywane lokalnie na urządzeniu</h3>
          <p className="text-slate-300">Następujące dane przechowywane są wyłącznie lokalnie na Twoim urządzeniu (baza Room i DataStore na Androidzie lub pamięć przeglądarki):</p>
          <ul className="list-disc space-y-1 pl-5 text-slate-300">
            <li>Wcześniejsze analizy playlist zapisane do przeglądania offline</li>
            <li>Historia wyszukiwania i skanowania płyt CD</li>
            <li>Lista zakupów „Do kupienia” oraz półka „Posiadam”</li>
            <li>Ustawienia aplikacji (motyw, język, opcjonalny fallback na Discogs)</li>
          </ul>
          <p className="text-slate-300">
            Możesz usuwać pojedyncze pozycje w dowolnym momencie albo trwale wyczyścić wszystkie dane przyciskiem{" "}
            <strong>Ustawienia → Wyczyść wszystkie zapisane dane</strong> (lub przez odinstalowanie aplikacji / wyczyszczenie danych przeglądarki).
          </p>
        </div>

        <div className="space-y-2">
          <h3 className="text-base font-semibold text-white">5. Żądania serwerowe i pamięć podręczna</h3>
          <p className="text-slate-300">
            Gdy analizujesz publiczny link playlisty, wyszukujesz album lub sprawdzasz kod EAN/UPC, zapytanie jest wysyłane po szyfrowanym połączeniu HTTPS do{" "}
            <code className="rounded bg-slate-900/70 px-1.5 py-0.5 text-xs text-sky-300">api.musica2cd.mobulum.com</code> (przez Cloudflare Edge Worker). Wygenerowane raporty
            zawierają wyłącznie publiczne metadane katalogowe (utwory, albumy, wydania CD, kody kreskowe) bez danych osobowych i są przechowywane tymczasowo (do 30 dni) w celu
            przyspieszenia działania i obsługi linków do udostępniania.
          </p>
        </div>

        <div className="space-y-2">
          <h3 className="text-base font-semibold text-white">6. Usługi zewnętrzne i infrastruktura</h3>
          <p className="text-slate-300">
            System korzysta z: <strong>Cloudflare</strong> (ochrona i proxy HTTPS — standardowe, krótkotrwałe logi HTTP), <strong>Google ML Kit</strong> (lokalne skanowanie kodów
            kreskowych), publicznych metadanych playlist z <strong>Spotify, Tidal, Deezer i Apple Music</strong> (pobieranych po stronie serwera), własnej lokalnej kopii{" "}
            <strong>MusicBrainz</strong>, opcjonalnego <strong>Discogs API</strong> (można wyłączyć w Ustawieniach) oraz otwartych usług <strong>genapire.mobulum.com</strong> i{" "}
            <strong>api-musica.mobulum.com</strong>.
          </p>
        </div>

        <div className="space-y-2">
          <h3 className="text-base font-semibold text-white">7. Okres przechowywania i Twoje prawa (RODO)</h3>
          <p className="text-slate-300">
            Dane lokalne pozostają na urządzeniu do czasu ich wyczyszczenia lub odinstalowania aplikacji. Tymczasowe raporty playlist na serwerze wygasają automatycznie po maksymalnie
            30 dniach. Zgodnie z RODO przysługuje Ci prawo dostępu do danych, ich sprostowania, usunięcia i ograniczenia przetwarzania. Ze względu na brak kont użytkowników pełne
            usunięcie danych wykonasz bezpośrednio w aplikacji (<strong>Ustawienia → Wyczyść wszystkie zapisane dane</strong>) lub kontaktując się z nami mailowo.
          </p>
        </div>

        <div className="space-y-2">
          <h3 className="text-base font-semibold text-white">8. Prywatność dzieci</h3>
          <p className="text-slate-300">
            Aplikacja musica2cd nie jest skierowana do dzieci poniżej 16. roku życia i nie zbiera świadomie danych osobowych dzieci.
          </p>
        </div>

        <div className="space-y-2">
          <h3 className="text-base font-semibold text-white">9. Zmiany w polityce prywatności</h3>
          <p className="text-slate-300">
            Zastrzegamy sobie prawo do aktualizacji niniejszej Polityki prywatności wraz z rozwojem projektu. Zmiany będą odzwierciedlane w dacie ostatniej aktualizacji powyżej oraz w
            publicznym repozytorium na GitHubie.
          </p>
        </div>
      </section>

      <div className="text-center">
        <Link href="/" className="text-sm text-[var(--accent)] underline hover:text-white">
          ← Back to musica2cd
        </Link>
      </div>
    </article>
  );
}
