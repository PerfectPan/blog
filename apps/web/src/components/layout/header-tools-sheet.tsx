import { Link } from "@tanstack/react-router";
import { LogOut, Rss, Search, UserRound, UserRoundPlus } from "lucide-react";
import { useT } from "../../lib/i18n/context.js";
import { GITHUB_LABEL, NAV_LOGIN, NAV_LOGOUT, NAV_SIGNUP, RSS_LABEL, SEARCH_TOOL } from "../../lib/i18n/messages.js";
import type { SessionUser } from "@blog/shared";
import { searchPalette } from "../search/search-palette-store";
import { GithubMark } from "./github-mark";
import { LocaleSwitcher } from "./locale-switcher";
import { SHEET_ROW } from "./term";

type HeaderToolsSheetProps = {
  sessionUser: SessionUser | null;
  onClose: () => void;
  onOpenLogout: () => void;
};

// Flat text sheet under the bar; every item closes it as its action
// (the window-level Escape listener covers Esc as well).
export function HeaderToolsSheet({ sessionUser, onClose, onOpenLogout }: HeaderToolsSheetProps) {
  const t = useT();

  return (
    <div className="absolute inset-x-0 top-full z-40 hidden flex-col border-b border-border bg-secondary px-3 pt-1 pb-2.5 shadow-[0_12px_28px_rgba(0,0,0,0.14)] max-[480px]:flex">
      {sessionUser ? (
        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenLogout();
          }}
          className={SHEET_ROW}
        >
          <LogOut size={14} aria-hidden="true" /> {t(NAV_LOGOUT)}
        </button>
      ) : (
        <>
          <Link to="/login" onClick={onClose} className={SHEET_ROW}>
            <UserRound size={14} aria-hidden="true" /> {t(NAV_LOGIN)}
          </Link>
          <Link to="/signup" onClick={onClose} className={SHEET_ROW}>
            <UserRoundPlus size={14} aria-hidden="true" /> {t(NAV_SIGNUP)}
          </Link>
        </>
      )}
      <button
        type="button"
        onClick={() => {
          onClose();
          searchPalette.open();
        }}
        className={SHEET_ROW}
      >
        <Search size={14} aria-hidden="true" /> {t(SEARCH_TOOL)}
      </button>
      <a href="https://github.com/PerfectPan" target="_blank" rel="noreferrer" onClick={onClose} className={SHEET_ROW}>
        <GithubMark size={14} /> {t(GITHUB_LABEL)}
      </a>
      <a href="/rss.xml" target="_blank" rel="noreferrer" onClick={onClose} className={SHEET_ROW}>
        <Rss size={14} aria-hidden="true" /> {t(RSS_LABEL)}
      </a>
      <LocaleSwitcher variant="sheet" />
    </div>
  );
}
