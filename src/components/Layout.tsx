import { useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../features/auth/useAuth";
import { useMainFocus } from "./useMainFocus";
import { StayConnected } from "../features/venue/VenueInfo";
import { useVenueSettings } from "../features/catalog/hooks";
import { mediaUrl } from "../features/catalog/media";
import { PlotlineTile } from "./PlotlineLogo";

/** The venue's square logo beside its name (T57.1). Decorative: the name next to it names the link. Gone if it can't load. */
function VenueLogo({ path }: { path: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return <img className="venue-logo" src={mediaUrl(path)} alt="" width={36} height={36} onError={() => setFailed(true)} />;
}

export function Layout() {
  const { user, profile, loading, signOut } = useAuth();
  // The venue's own name heads its site (Plotline shows only in the footer, RESEARCH M11). The settings query is
  // shared with the pages, so this is no extra request on most of them.
  const settings = useVenueSettings().data;
  const venueName = settings?.name ?? "";
  const displayName = profile?.full_name || user?.email;
  const { mainRef, skipToMain } = useMainFocus();
  // "/" and "/book" are one page (T57.3): its links there keep the day and sport being chosen, and so the picks.
  const { pathname, search } = useLocation();
  const chosen = pathname === "/" || pathname === "/book" ? search : "";

  return (
    <div className="app player">
      <a href="#main" className="skip-link" onClick={skipToMain}>
        Skip to main content
      </a>
      <header className="site-header">
        <div className="container header-inner">
          <Link to={{ pathname: "/", search: chosen }} className="brand venue-name">
            {settings?.logo_path && <VenueLogo key={settings.logo_path} path={settings.logo_path} />}
            {/* Until the name loads (or if it can't), the link still needs a name. */}
            {venueName || <span className="sr-only">Home</span>}
          </Link>

          <nav className="nav" aria-label="Main">
            <NavLink to={{ pathname: "/book", search: chosen }}>Book</NavLink>
            {user && <NavLink to="/me/bookings">My bookings</NavLink>}
          </nav>

          <div className="auth-area">
            {loading ? null : user ? (
              <>
                <span className="user-name" title={user.email}>
                  {displayName}
                </span>
                <button
                  type="button"
                  className="btn btn-small btn-ghost"
                  onClick={signOut}
                >
                  Log out
                </button>
              </>
            ) : (
              <Link to="/login" className="btn btn-small">
                Log in
              </Link>
            )}
          </div>
        </div>
      </header>

      <main id="main" className="container main" tabIndex={-1} ref={mainRef}>
        <Outlet />
      </main>

      <footer className="site-footer">
        <div className="container">
          <StayConnected />
          <div className="footer-row">
            <span>© {new Date().getFullYear()}{venueName && ` ${venueName}`}</span>
            <span className="powered-by">
              Powered by <PlotlineTile size={20} /><span className="plotline-wordmark">plotline</span>
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
