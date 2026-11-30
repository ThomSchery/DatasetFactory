import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Outlet, useLocation, useMatches } from "react-router";

import { AppMenu } from "../components/common/AppMenu";
import { Button } from "../components/common/Button";
import { Icon } from "../components/common/Icon";
import { NavItem } from "../components/common/NavItem";
import { SideNav } from "../components/common/SideNav";
import { useTouchTargets } from "../components/common/TouchTargets/useTouchTargets";
import { OcrEngineDialog } from "./OcrEngineDialog";
import {
  MENU_DESTINATIONS,
  SECTION_DESTINATIONS,
  WORKSPACE_DESTINATIONS,
  WORKSPACE_SWITCH_PATHS,
} from "./navigation";
import "./AppShell.css";

const MAIN_CONTENT_ID = "df-main";

export interface ProfileSettingsMenu {
  profileSettingsOpen: boolean;
  closeProfileSettings: () => void;
}

interface RouteHandle {
  heading?: string;
  /** The screen draws its own visible `<h1>` (Run Setup, Review frames). */
  headingInScreen?: boolean;
}

function useRouteHandle(): RouteHandle {
  const matches = useMatches();
  for (let index = matches.length - 1; index >= 0; index -= 1) {
    const handle = matches[index].handle as RouteHandle | undefined;
    if (handle?.heading !== undefined) {
      return handle;
    }
  }
  return { heading: "DatasetFactory" };
}

/**
 * FE-038: width of the classic scrollbar of this browser (0 for overlay bars).
 * The content area reserves room for it, and the right padding gives that room
 * back to the margin, so the layout is 24 px from the window edge on both sides
 * whether or not the page scrolls.
 */
function measureScrollbarWidth(): number {
  const probe = document.createElement("div");
  probe.style.cssText = "overflow:scroll;position:absolute;visibility:hidden;width:100px;height:100px";
  document.body.appendChild(probe);
  const width = probe.offsetWidth - probe.clientWidth;
  probe.remove();
  return width;
}

/**
 * Final mockup frame: a compact top bar, collapsible icon rail at every width,
 * shared Upload / Profile / Run switch and the live routed screen. Exports and
 * OCR diagnostics stay reachable from More. The heading remains accessible.
 */
export function AppShell() {
  useTouchTargets();
  const handle = useRouteHandle();
  const location = useLocation();
  const [stripOpen, setStripOpen] = useState(true);
  const [ocrOpen, setOcrOpen] = useState(false);
  const [profileSettingsOpen, setProfileSettingsOpen] = useState(false);
  const profileRoute = location.pathname.replace(/\/$/, "");
  const isProfile = profileRoute === "/profiles" || profileRoute === "/profiles/new";
  useEffect(() => setProfileSettingsOpen(false), [location.key]);
  useLayoutEffect(() => {
    document.documentElement.style.setProperty("--scrollbar-width", `${String(measureScrollbarWidth())}px`);
  }, []);
  const navId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const showSwitch = WORKSPACE_SWITCH_PATHS.includes(location.pathname);

  return (
    <div className="df-shell" data-strip={stripOpen ? "open" : "closed"}>
      <a className="df-shell__skip" href={`#${MAIN_CONTENT_ID}`}>
        Skip to content
      </a>

      <header className="df-shell__bar">
        <Button
          aria-controls={navId}
          aria-expanded={stripOpen}
          aria-label="Sections"
          className="df-shell__toggle"
          onClick={() => { setStripOpen((open) => !open); }}
          ref={toggleRef}
          title="Sections"
          variant="muted"
        >
          <Icon name="menu" />
        </Button>
        <nav aria-label="More destinations" className="df-shell__more">
          <AppMenu
            actions={(close) => (
              <>
                <li>
                  <Button
                    className="df-shell__menu-action"
                    onClick={() => {
                      close();
                      setOcrOpen(true);
                    }}
                    variant="muted"
                  >
                    <Icon name="info" />
                    OCR engine
                  </Button>
                </li>
                {isProfile ? (
                  <li>
                    <Button
                      className="df-shell__menu-action"
                      onClick={() => {
                        close();
                        setProfileSettingsOpen(true);
                      }}
                      variant="muted"
                    >
                      <Icon name="setting" />
                      Profile OCR settings
                    </Button>
                  </li>
                ) : null}
              </>
            )}
            destinations={MENU_DESTINATIONS}
            label="More"
          />
        </nav>
      </header>

      <SideNav
        id={navId}
        items={SECTION_DESTINATIONS}
        label="Sections"
        mode="strip"
        onClose={() => { setStripOpen(false); }}
        open={stripOpen}
        returnFocusRef={toggleRef}
      />

      <main className="df-shell__main" id={MAIN_CONTENT_ID}>
        <div className="df-shell__content">
        {handle.headingInScreen === true ? null : (
          <h1 className="df-visually-hidden">{handle.heading}</h1>
        )}
        {showSwitch ? (
          <nav aria-label="Workspace steps" className="df-shell__switch">
            <ul className="df-shell__segments">
              {WORKSPACE_DESTINATIONS.map((destination) => (
                <li key={destination.path}>
                  <NavItem
                    end={destination.end}
                    icon={<Icon name={destination.icon} />}
                    to={destination.path}
                    variant="segment"
                  >
                    {destination.label}
                  </NavItem>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
        <Outlet context={{ profileSettingsOpen, closeProfileSettings: () => setProfileSettingsOpen(false) } satisfies ProfileSettingsMenu} />
        </div>
      </main>

      <OcrEngineDialog
        onClose={() => {
          setOcrOpen(false);
        }}
        open={ocrOpen}
      />
    </div>
  );
}
