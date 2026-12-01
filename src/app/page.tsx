import Image from "next/image";
import { isSupabaseConfigured, supabaseRequest } from "@/lib/supabase/rest";
import { PrivacyChoicesButton } from "@/components/analytics-consent";

const navigation = [
  ["about", "About Us"],
  ["courses", "Courses Offered"],
  ["services", "Services"],
  ["infrastructure", "Infrastructure"],
  ["future", "Plans for Future"],
  ["contact", "Contact"],
] as const;

const featureCards = [
  {
    number: "01",
    title: "About Us",
    href: "#about",
    text: "Learn about the hospital, its public-service role and its commitment to accessible care.",
    icon: "✳",
  },
  {
    number: "02",
    title: "Courses Offered",
    href: "#courses",
    text: "Explore verified training and learning opportunities as they become available.",
    icon: "⌘",
  },
  {
    number: "03",
    title: "Services",
    href: "#services",
    text: "Find information about hospital services and the International Vaccination Centre.",
    icon: "＋",
  },
  {
    number: "04",
    title: "Infrastructure",
    href: "#infrastructure",
    text: "Discover the facilities and spaces that support patient care and public health.",
    icon: "▦",
  },
  {
    number: "05",
    title: "Plans for Future",
    href: "#future",
    text: "Read about priorities and initiatives published by the hospital.",
    icon: "↗",
  },
  {
    number: "06",
    title: "Contact",
    href: "#contact",
    text: "Get in touch through verified hospital contact channels.",
    icon: "◎",
  },
];

export const dynamic = "force-dynamic";

type PublicPage = { slug: string; title: string; body: { summary?: string }; published: boolean };
type Announcement = { id: string; title: string; body: string; starts_at: string | null };

export default async function Home() {
  const phone = process.env.NEXT_PUBLIC_HOSPITAL_PHONE;
  const email = process.env.NEXT_PUBLIC_HOSPITAL_EMAIL;
  const content = new Map<string, PublicPage>();
  let announcements: Announcement[] = [];
  let contentUnavailable = false;
  if (isSupabaseConfigured()) {
    try {
      const [pages, published] = await Promise.all([
        supabaseRequest<PublicPage[]>("/rest/v1/hospital_pages?select=slug,title,body,published&published=eq.true", {}),
        supabaseRequest<Announcement[]>("/rest/v1/announcements?select=id,title,body,starts_at&published=eq.true&order=starts_at.desc&limit=3", {}),
      ]);
      pages.forEach((page) => content.set(page.slug, page));
      announcements = published;
    } catch {
      contentUnavailable = true;
    }
  }
  const aboutSummary = content.get("about")?.body?.summary;
  const publishedCoursesSummary = content.get("courses")?.body?.summary;
  const publishedServicesSummary = content.get("services")?.body?.summary;
  const publishedInfrastructureSummary = content.get("infrastructure")?.body?.summary;
  const publishedFutureSummary = content.get("future")?.body?.summary;
  const publishedContactSummary = content.get("contact")?.body?.summary;

  return (
    <>
      <div className="utility-bar">
        <div className="site-container utility-content">
          <span>Government healthcare · Indiranagar, Bengaluru</span>
          <span>Public information and patient services</span>
        </div>
      </div>

      <header className="site-header">
        <div className="site-container header-content">
          <a className="brand" href="#home" aria-label="Sir C. V. Raman General Hospital home">
            <Image
              src="/images/hospital-emblem.png"
              alt="Sir C. V. Raman General Hospital emblem"
              width={76}
              height={76}
              priority
              className="brand-emblem"
            />
            <span className="brand-copy">
              <span className="brand-kicker">Government of Karnataka</span>
              <span className="brand-name">Sir C. V. Raman</span>
              <span className="brand-subtitle">General Hospital · Indiranagar</span>
            </span>
          </a>
          <nav className="desktop-nav" aria-label="Main navigation">
            {navigation.map(([id, label]) => (
              <a key={id} href={`#${id}`}>{label}</a>
            ))}
          </nav>
          <a className="button button-primary header-booking" href="/vaccination/terms">
            Book a Yellow Fever Vaccination
            <span aria-hidden="true">↗</span>
          </a>
        </div>
      </header>

      <main>
        {contentUnavailable && <div className="content-status" role="status">Hospital content service is temporarily unavailable; showing the public information baseline.</div>}
        <section className="hero" id="home" aria-labelledby="hero-title">
          <Image
            src="/images/hospital-entrance.png"
            alt=""
            fill
            priority
            sizes="100vw"
            className="hero-image"
          />
          <div className="hero-shade" />
          <div className="site-container hero-content">
            <span className="eyebrow eyebrow-light">
              SIR C. V. RAMAN GENERAL HOSPITAL · BENGALURU
            </span>
            <h1 id="hero-title">
              Care rooted in
              <br />
              <em>community and compassion.</em>
            </h1>
            <p>
              Hospital information, public services and verified updates for
              patients and the Indiranagar community.
            </p>
            <div className="hero-actions">
              <a className="button button-light" href="#about">Explore the hospital <span>→</span></a>
              <a className="hero-text-link" href="#services">View services <span>↗</span></a>
            </div>
          </div>
          <div className="hero-caption">Hospital entrance · Indiranagar, Bengaluru</div>
        </section>

        <section className="quick-strip" aria-label="Patient information">
          <div className="site-container quick-items">
            <div className="quick-item">
              <span className="quick-icon" aria-hidden="true">✚</span>
              <span><strong>Public healthcare</strong><small>Serving the local community</small></span>
            </div>
            <div className="quick-item">
              <span className="quick-icon" aria-hidden="true">◷</span>
              <span><strong>Visit information</strong><small>Confirm schedules before travel</small></span>
            </div>
            <div className="quick-item">
              <span className="quick-icon" aria-hidden="true">◎</span>
              <span><strong>Yellow Fever Centre</strong><small>Separate booking portal</small></span>
            </div>
          </div>
        </section>

        <section className="section site-container" id="about">
          <div className="section-heading">
            <div>
              <span className="eyebrow">WELCOME</span>
              <h2>{content.get("about")?.title ?? "Hospital services, information and care."}</h2>
            </div>
            <p>
              {aboutSummary ?? "A clearer way to find hospital information and services. Please confirm current clinical, contact and operational details with the hospital before making a visit."}
            </p>
          </div>
          <div className="feature-grid">
            {featureCards.map((card) => (
              <a className="feature-card" href={card.href} key={card.number}>
                <span className="card-number">{card.number} / INFORMATION</span>
                <span className="feature-symbol" aria-hidden="true">{card.icon}</span>
                <h3>{content.get(card.href.slice(1))?.title ?? card.title}</h3>
                <p>{content.get(card.href.slice(1))?.body?.summary ?? card.text}</p>
                <span className="card-link">Explore <span aria-hidden="true">↗</span></span>
              </a>
            ))}
          </div>
        </section>

        <section className="service-band" id="services">
          <div className="site-container service-layout">
            <div>
              <span className="eyebrow eyebrow-light">HOSPITAL SERVICES</span>
              <h2>{content.get("services")?.title ?? "Information that helps you plan your visit."}</h2>
              <p>
                {publishedServicesSummary ?? "Check service availability and requirements through official hospital channels. This website does not provide diagnosis, emergency dispatch or medical advice."}
              </p>
              <a className="button button-light" href="#contact">Contact the hospital <span>→</span></a>
            </div>
            <div className="service-list">
              <article>
                <span>01</span>
                <div><h3>Outpatient and hospital services</h3><p>Confirm clinic availability and visiting arrangements before travel.</p></div>
                <span aria-hidden="true">↗</span>
              </article>
              <article>
                <span>02</span>
                <div><h3>International Vaccination Centre</h3><p>Yellow Fever booking has a separate, secure registration portal.</p></div>
                <a href="/vaccination/terms" aria-label="Open Yellow Fever booking terms">↗</a>
              </article>
              <article>
                <span>03</span>
                <div><h3>Courses and public health</h3><p>Use published notices for current learning and service information.</p></div>
                <a href="#courses" aria-label="View courses">↗</a>
              </article>
            </div>
          </div>
        </section>

        <section className="section site-container detail-section" id="courses">
          <div>
            <span className="eyebrow">LEARNING & DEVELOPMENT</span>
            <h2>{content.get("courses")?.title ?? "Courses Offered"}</h2>
            </div>
            <p>
              {publishedCoursesSummary ?? "Current courses, eligibility, fees and schedules must be confirmed by hospital administration. Verified notices will be published here when available."}
          </p>
          <div className="notice-card">
            <span className="notice-icon" aria-hidden="true">i</span>
            <div><strong>Course information</strong><p>Please contact the hospital for current course availability and application details.</p></div>
          </div>
        </section>

        <section className="facility-section" id="infrastructure">
          <div className="site-container facility-layout">
            <div>
              <span className="eyebrow">HOSPITAL FACILITIES</span>
              <h2>{content.get("infrastructure")?.title ?? "Infrastructure that supports care."}</h2>
              <p>{publishedInfrastructureSummary ?? "Find verified information about hospital facilities and patient services. Availability may change; contact the hospital for current details."}</p>
              <ul className="check-list">
                <li>Patient service information</li>
                <li>Hospital access and visitor guidance</li>
                <li>Verified service notices</li>
              </ul>
            </div>
            <div className="facility-photo">
              <Image
                src="/images/hospital-entrance.png"
                alt="Entrance of Sir C. V. Raman General Hospital"
                fill
                sizes="(max-width: 760px) 100vw, 48vw"
              />
              <span>Sir C. V. Raman General Hospital</span>
            </div>
          </div>
        </section>

        <section className="future-section" id="future">
          <div className="site-container future-content">
            <div><span className="eyebrow eyebrow-light">LOOKING AHEAD</span><h2>{content.get("future")?.title ?? "Plans for Future"}</h2></div>
            <p>{publishedFutureSummary ?? "Hospital initiatives and future priorities should be shared through verified announcements from authorised hospital staff."}</p>
            <a className="button button-light" href="#contact">Get in touch <span>→</span></a>
          </div>
        </section>

        <section className="section site-container contact-section" id="contact">
          <div>
            <span className="eyebrow">CONTACT & VISIT</span>
            <h2>{content.get("contact")?.title ?? "We’re here to help you find the right information."}</h2>
            <p>{publishedContactSummary ?? "For urgent medical help, contact local emergency services or go to the nearest emergency department. Do not rely on this website for emergency response."}</p>
          </div>
          <div className="contact-card">
            <span className="eyebrow">HOSPITAL INFORMATION</span>
            <address>
              Sir C. V. Raman General Hospital<br />
              Indiranagar, Bengaluru, Karnataka, India
            </address>
            {phone ? <a href={`tel:${phone}`}>Phone: {phone}</a> : <p>Phone details are being verified.</p>}
            {email ? <a href={`mailto:${email}`}>Email: {email}</a> : <p>Email details are being verified.</p>}
            <small>Contact details should be confirmed with the hospital before use.</small>
          </div>
        </section>
      </main>

      {announcements.length > 0 && <section className="public-announcements" aria-label="Hospital announcements">
        <div className="site-container">
          <span className="eyebrow">LATEST UPDATES</span><h2>Hospital announcements</h2>
          <div className="announcement-list">{announcements.map((announcement) => <article key={announcement.id}>
            <span className="eyebrow">{announcement.starts_at ? new Date(announcement.starts_at).toLocaleDateString("en-IN") : "NOTICE"}</span>
            <h3>{announcement.title}</h3><p>{announcement.body}</p>
          </article>)}</div>
        </div>
      </section>}

      <footer className="site-footer">
        <div className="site-container footer-content">
          <a className="footer-brand" href="#home">
            <Image src="/images/hospital-emblem.png" alt="" width={44} height={44} />
            <span>Sir C. V. Raman General Hospital<small>Indiranagar · Bengaluru</small></span>
          </a>
          <div className="footer-links">
            <a href="/privacy">Privacy notice</a>
            <PrivacyChoicesButton />
            <a href="/feedback">Website feedback</a>
            <a href="/admin/login">Staff sign in</a>
            </div>
            <p>Official hospital information should be verified before publication.</p>
        </div>
      </footer>
    </>
  );
}
