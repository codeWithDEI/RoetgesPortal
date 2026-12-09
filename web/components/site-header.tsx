import Image from "next/image";
import Link from "next/link";
import {
  formatReviewDate,
  latestSourceReview,
  sourceReviewMessages,
} from "@/lib/source-review";

export function SiteHeader() {
  return (
    <>
      <a className="skip-link" href="#main-content">
        Zum Inhalt springen
      </a>
      <header className="site-header">
        <div className="site-header__inner">
          <Link className="brand" href="/" aria-label="RötgesPortal Startseite">
            <Image
              alt=""
              className="brand__logo"
              height="54"
              priority
              src="/roetgesportal-mark.svg"
              unoptimized
              width="54"
            />
            <span className="brand__copy">
              <span className="brand__name">RötgesPortal</span>
              <span className="brand__claim">Unabhängig informiert</span>
            </span>
          </Link>
          <nav className="primary-nav" aria-label="Hauptnavigation">
            <Link href="/">Themen</Link>
            <Link href="/karte">Karte</Link>
            <Link href="/neu">Aktuelles</Link>
            <Link className="primary-nav__future" href="/projekt">
              Projekt
            </Link>
          </nav>
        </div>
        <div className="site-header__review">
          {latestSourceReview ? (
            <p className="site-header__review-inner">
              <strong>
                Offizielle Quellen zuletzt geprüft:{" "}
                <time dateTime={latestSourceReview.date}>
                  {formatReviewDate(latestSourceReview.date)}
                </time>
              </strong>
              <span>{sourceReviewMessages[latestSourceReview.outcome]}</span>
              <Link href="/projekt#quellenpruefung">Prüfumfang</Link>
            </p>
          ) : (
            <p className="site-header__review-inner">
              Für die offiziellen Quellen ist noch keine vollständige Prüfung dokumentiert.
            </p>
          )}
        </div>
      </header>
    </>
  );
}
