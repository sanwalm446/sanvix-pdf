import { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  ChevronDown,
  LogIn,
  LogOut,
  Menu,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { getToolsByIds, HEADER_CATEGORY_GROUPS, PDF_TOOLS } from '../data/toolsCatalog';
import type { NavSection, ToolDefinition, ToolId } from '../types/pdf';
import { getLocalizedGroupMeta, getLocalizedToolTitle } from '../utils/uiTranslations';
import { useAuth } from './AuthProvider';
import { ToolIcon } from './ToolIcon';
import { useUiLanguage } from './UiLanguageContext';

interface HeaderProps {
  activeNav: NavSection;
  activeTool: ToolId | null;
  onNavigate: (nav: NavSection) => void;
  onSelectTool: (toolId: ToolId) => void;
  onSearchTools: () => void;
  onOpenEditor: () => void;
}

type ActiveDropdown = 'convert' | 'edit' | 'image' | 'all' | null;

const CONVERT_GROUP_IDS = new Set(['convert-to', 'convert-from']);
const EDIT_GROUP_IDS = new Set(['edit', 'organize', 'security']);
const IMAGE_GROUP_IDS = new Set(['image-tools']);

export function Header({
  activeNav,
  activeTool,
  onNavigate,
  onSelectTool,
  onSearchTools,
  onOpenEditor,
}: HeaderProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [openDropdown, setOpenDropdown] = useState<ActiveDropdown>(null);
  const headerRef = useRef<HTMLElement>(null);

  const { user, loading, isAdmin, signInWithGmail, signOutUser, authError, clearAuthError } =
    useAuth();
  const { language, strings } = useUiLanguage();

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenDropdown(null);
        setMobileOpen(false);
      }
    };
    const handleClickOutside = (event: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(event.target as Node)) {
        setOpenDropdown(null);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  const closeAllMenus = () => {
    setOpenDropdown(null);
    setMobileOpen(false);
  };

  const handleNavClick = (id: NavSection) => {
    closeAllMenus();
    onNavigate(id);
  };

  const handleToolClick = (toolId: ToolId) => {
    closeAllMenus();
    onSelectTool(toolId);
  };

  const handleSearchClick = () => {
    closeAllMenus();
    onSearchTools();
  };

  const toggleDropdown = (name: Exclude<ActiveDropdown, null>) => {
    setMobileOpen(false);
    setOpenDropdown((prev) => (prev === name ? null : name));
  };

  const renderMenuToolButton = (tool: ToolDefinition) => (
    <button
      key={tool.id}
      type="button"
      onClick={() => handleToolClick(tool.id)}
      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-start transition-colors cursor-pointer group ${
        activeTool === tool.id
          ? 'bg-rose-50 text-rose-800'
          : 'text-slate-700 hover:bg-slate-50 hover:text-slate-900'
      }`}
    >
      <ToolIcon toolId={tool.id} size="sm" />
      <span className="text-sm font-medium leading-tight whitespace-nowrap truncate">
        {getLocalizedToolTitle(tool.id, tool.title, language)}
      </span>
    </button>
  );

  const convertGroups = HEADER_CATEGORY_GROUPS.filter((g) => CONVERT_GROUP_IDS.has(g.id));
  const editGroups = HEADER_CATEGORY_GROUPS.filter((g) => EDIT_GROUP_IDS.has(g.id));
  const imageGroups = HEADER_CATEGORY_GROUPS.filter((g) => IMAGE_GROUP_IDS.has(g.id));

  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4 lg:gap-5">
        {/* Zone 1: Brand mark */}
        <button
          type="button"
          onClick={() => handleNavClick('home')}
          className="flex items-center gap-2.5 whitespace-nowrap shrink-0 text-start group cursor-pointer"
        >
          <svg
            width="30"
            height="30"
            viewBox="0 0 32 32"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
            className="shrink-0"
          >
            <rect x="2" y="2" width="28" height="28" rx="7" fill="#0F172A" />
            <path d="M9 8H18.5L23 12.5V24H9V8Z" fill="#FFFFFF" />
            <path d="M18 8V13H23" fill="#CBD5E1" />
            <path d="M12 16H20" stroke="#BE123C" strokeWidth="2.2" strokeLinecap="round" />
            <path d="M12 20H17" stroke="#0F172A" strokeWidth="2" strokeLinecap="round" />
          </svg>
          <span
            dir="ltr"
            className="font-display text-lg font-bold tracking-tight text-slate-900 group-hover:text-rose-700 transition-colors"
          >
            Sanvix PDF
          </span>
        </button>

        {/* Zone 2: Category & Tools Navigation (5 crisp single-line controls) */}
        <nav aria-label="Primary Navigation" className="hidden lg:flex items-center gap-4 xl:gap-6">
          <button
            type="button"
            aria-expanded={openDropdown === 'all'}
            onClick={() => toggleDropdown('all')}
            className={`inline-flex items-center gap-1 py-1.5 text-sm font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              openDropdown === 'all' ? 'text-rose-700' : 'text-slate-900 hover:text-rose-700'
            }`}
          >
            <span>{strings.nav.allTools}</span>
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform ${
                openDropdown === 'all' ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </button>

          <button
            type="button"
            aria-expanded={openDropdown === 'convert'}
            onClick={() => toggleDropdown('convert')}
            className={`inline-flex items-center gap-1 py-1.5 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              openDropdown === 'convert' ? 'text-rose-700' : 'text-slate-700 hover:text-slate-900'
            }`}
          >
            <span>{strings.nav.convertPdf}</span>
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform ${
                openDropdown === 'convert' ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </button>

          <button
            type="button"
            aria-expanded={openDropdown === 'edit'}
            onClick={() => toggleDropdown('edit')}
            className={`inline-flex items-center gap-1 py-1.5 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              openDropdown === 'edit' ? 'text-rose-700' : 'text-slate-700 hover:text-slate-900'
            }`}
          >
            <span>{strings.nav.editPdf}</span>
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform ${
                openDropdown === 'edit' ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </button>

          <button
            type="button"
            aria-expanded={openDropdown === 'image'}
            onClick={() => toggleDropdown('image')}
            className={`inline-flex items-center gap-1 py-1.5 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              openDropdown === 'image' ? 'text-rose-700' : 'text-slate-700 hover:text-slate-900'
            }`}
          >
            <span>{strings.nav.imageTools}</span>
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform ${
                openDropdown === 'image' ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </button>

          <button
            type="button"
            onClick={() => handleNavClick('assistant')}
            className={`inline-flex items-center gap-1.5 py-1.5 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              !activeTool && activeNav === 'assistant'
                ? 'text-rose-700'
                : 'text-slate-700 hover:text-slate-900'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-rose-700" aria-hidden="true" />
            <span>{strings.nav.aiAssistant}</span>
          </button>
        </nav>

        {/* Zone 3: Search, Admin, Account, Primary CTA, Mobile Toggle */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleSearchClick}
            aria-label={strings.nav.searchTools}
            title={strings.nav.searchTools}
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            <Search className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
            <span>{strings.nav.search}</span>
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={() => handleNavClick('admin')}
              className={`hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                !activeTool && activeNav === 'admin'
                  ? 'bg-rose-50 text-rose-700 border border-rose-200'
                  : 'text-slate-700 hover:bg-slate-100 border border-transparent'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{strings.nav.admin}</span>
            </button>
          )}

          {!loading &&
            (user ? (
              <div className="hidden sm:flex items-center gap-2 border border-slate-200 rounded-lg px-2.5 py-1 bg-slate-50/70">
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || user.email || 'User avatar'}
                    className="w-6 h-6 rounded-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <span className="w-6 h-6 rounded-full bg-slate-800 text-white text-xs font-bold flex items-center justify-center">
                    {(user.email || 'U')[0].toUpperCase()}
                  </span>
                )}
                <span className="text-xs font-medium text-slate-700 max-w-[115px] truncate">
                  {user.displayName || user.email}
                </span>
                <button
                  type="button"
                  onClick={() => void signOutUser()}
                  aria-label={strings.nav.signOut}
                  title={strings.nav.signOut}
                  className="p-1 text-slate-400 hover:text-red-700 rounded cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void signInWithGmail()}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 border border-slate-300 bg-white hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5 text-rose-700" aria-hidden="true" />
                <span>{strings.nav.signInWithGmail}</span>
              </button>
            ))}

          <button
            type="button"
            onClick={() => {
              closeAllMenus();
              onOpenEditor();
            }}
            className="hidden sm:inline-flex items-center justify-center px-3.5 py-1.5 text-sm font-semibold text-white bg-rose-700 hover:bg-rose-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {strings.nav.editPdfCta}
          </button>

          <button
            type="button"
            onClick={() => {
              setOpenDropdown(null);
              setMobileOpen((prev) => !prev);
            }}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
            className="lg:hidden inline-flex items-center justify-center w-10 h-10 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Desktop Category Dropdowns & Full Categorized Mega-Menu */}
      {openDropdown && (
        <div
          role="region"
          aria-label="Tools category menu"
          className="hidden lg:block absolute left-0 right-0 top-16 z-40 px-4 sm:px-6 lg:px-8 pt-2 pointer-events-none"
        >
          <div
            className={`mx-auto rounded-2xl border border-slate-200 bg-white shadow-xl shadow-slate-900/10 p-6 pointer-events-auto ${
              openDropdown === 'all'
                ? 'max-w-6xl'
                : openDropdown === 'edit'
                ? 'max-w-4xl'
                : openDropdown === 'image'
                ? 'max-w-md'
                : 'max-w-2xl'
            }`}
          >
            {openDropdown === 'all' && (
              <div className="space-y-6">
                <div className="grid grid-cols-3 xl:grid-cols-4 gap-6">
                  {HEADER_CATEGORY_GROUPS.map((group) => {
                    const groupTools = getToolsByIds(group.toolIds);
                    const groupMeta = getLocalizedGroupMeta(group, language);
                    return (
                      <div key={group.id} className="space-y-2.5">
                        <p className="text-xs font-bold tracking-wide text-slate-500 uppercase px-2.5">
                          {groupMeta.label}
                        </p>
                        <div className="space-y-1">
                          {groupTools.map(renderMenuToolButton)}
                          {group.includesAiAssistant && (
                            <button
                              type="button"
                              onClick={() => handleNavClick('assistant')}
                              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-start text-slate-700 hover:bg-rose-50 hover:text-rose-800 transition-colors cursor-pointer"
                            >
                              <div className="w-8 h-8 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 flex items-center justify-center shrink-0">
                                <Sparkles className="w-4 h-4" />
                              </div>
                              <span className="text-sm font-medium whitespace-nowrap">
                                {strings.nav.aiAssistant}
                              </span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-4 text-xs">
                  <div className="flex items-center gap-4 text-slate-600">
                    <button
                      type="button"
                      onClick={() => handleNavClick('tools')}
                      className="font-semibold text-rose-700 hover:underline cursor-pointer"
                    >
                      {strings.nav.viewAllTools(PDF_TOOLS.length)}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNavClick('about')}
                      className="hover:text-slate-900 cursor-pointer"
                    >
                      {strings.nav.about}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNavClick('help')}
                      className="hover:text-slate-900 cursor-pointer"
                    >
                      {strings.nav.helpAndSupport}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNavClick('settings')}
                      className="hover:text-slate-900 cursor-pointer"
                    >
                      {strings.nav.settings}
                    </button>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => handleNavClick('admin')}
                        className="font-semibold text-slate-800 hover:text-rose-700 cursor-pointer"
                      >
                        {strings.nav.adminAnalytics}
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleSearchClick}
                    className="inline-flex items-center gap-1.5 font-medium text-slate-700 hover:text-rose-700 cursor-pointer"
                  >
                    <Search className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{strings.nav.searchAllTools}</span>
                  </button>
                </div>
              </div>
            )}

            {openDropdown === 'convert' && (
              <div className="grid grid-cols-2 gap-6">
                {convertGroups.map((group) => (
                  <div key={group.id} className="space-y-2.5">
                    <p className="text-xs font-bold tracking-wide text-slate-500 uppercase px-2.5">
                      {getLocalizedGroupMeta(group, language).label}
                    </p>
                    <div className="space-y-1">{getToolsByIds(group.toolIds).map(renderMenuToolButton)}</div>
                  </div>
                ))}
              </div>
            )}

            {openDropdown === 'edit' && (
              <div className="grid grid-cols-3 gap-6">
                {editGroups.map((group) => (
                  <div key={group.id} className="space-y-2.5">
                    <p className="text-xs font-bold tracking-wide text-slate-500 uppercase px-2.5">
                      {getLocalizedGroupMeta(group, language).label}
                    </p>
                    <div className="space-y-1">{getToolsByIds(group.toolIds).map(renderMenuToolButton)}</div>
                  </div>
                ))}
              </div>
            )}

            {openDropdown === 'image' && (
              <div className="space-y-2.5">
                {imageGroups.map((group) => (
                  <div key={group.id} className="space-y-2.5">
                    <p className="text-xs font-bold tracking-wide text-slate-500 uppercase px-2.5">
                      {getLocalizedGroupMeta(group, language).label}
                    </p>
                    <div className="grid grid-cols-1 gap-1">
                      {getToolsByIds(group.toolIds).map(renderMenuToolButton)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {authError && (
        <div
          role="alert"
          className="bg-amber-50 border-t border-amber-200 px-4 py-2 text-xs text-amber-900 flex items-center justify-between gap-3"
        >
          <span>{authError}</span>
          <button
            type="button"
            onClick={clearAuthError}
            className="font-semibold underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <nav
          aria-label="Mobile Navigation"
          className="lg:hidden border-t border-slate-200 bg-white px-4 py-4 space-y-4 max-h-[calc(100vh-4rem)] overflow-y-auto"
        >
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSearchClick}
              className="flex-1 inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border border-slate-200 bg-slate-50 text-sm font-medium text-slate-800 cursor-pointer"
            >
              <Search className="w-4 h-4 text-slate-500" aria-hidden="true" />
              <span>{strings.nav.searchTools}</span>
            </button>
            <button
              type="button"
              onClick={() => handleNavClick('assistant')}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg border border-rose-200 bg-rose-50 text-sm font-semibold text-rose-800 cursor-pointer"
            >
              <Sparkles className="w-4 h-4" aria-hidden="true" />
              <span>{strings.nav.aiAssistant}</span>
            </button>
          </div>

          <div className="space-y-4">
            {HEADER_CATEGORY_GROUPS.map((group) => {
              const tools = getToolsByIds(group.toolIds);
              return (
                <div key={group.id} className="space-y-1.5">
                  <p className="text-[11px] font-bold tracking-wider uppercase text-slate-500 px-1">
                    {getLocalizedGroupMeta(group, language).label}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                    {tools.map(renderMenuToolButton)}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pt-3 border-t border-slate-100 grid grid-cols-3 gap-2">
            {(['about', 'help', 'settings'] as const).map((sec) => (
              <button
                key={sec}
                type="button"
                onClick={() => handleNavClick(sec)}
                className={`px-2.5 py-2 rounded-lg text-xs font-medium text-center cursor-pointer ${
                  !activeTool && activeNav === sec
                    ? 'bg-rose-50 text-rose-800'
                    : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {sec === 'about'
                  ? strings.nav.about
                  : sec === 'help'
                  ? strings.nav.helpShort
                  : strings.nav.settings}
              </button>
            ))}
          </div>

          {isAdmin && (
            <button
              type="button"
              onClick={() => handleNavClick('admin')}
              className={`flex items-center gap-2 w-full text-start px-3 py-2.5 rounded-lg text-sm font-semibold cursor-pointer ${
                !activeTool && activeNav === 'admin'
                  ? 'bg-rose-50 text-rose-800'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              <BarChart3 className="w-4 h-4" aria-hidden="true" />
              <span>{strings.nav.adminAnalytics}</span>
            </button>
          )}

          <div className="pt-2 border-t border-slate-100 space-y-2">
            {!loading &&
              (user ? (
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200">
                  <span className="text-xs font-medium text-slate-700 truncate">
                    {user.email}
                  </span>
                  <button
                    type="button"
                    onClick={() => void signOutUser()}
                    className="text-xs font-semibold text-red-700 cursor-pointer shrink-0"
                  >
                    {strings.nav.signOut}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    closeAllMenus();
                    void signInWithGmail();
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-800 border border-slate-300 bg-white hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  <LogIn className="w-4 h-4 text-rose-700" aria-hidden="true" />
                  <span>{strings.nav.signInWithGmail}</span>
                </button>
              ))}

            <button
              type="button"
              onClick={() => {
                closeAllMenus();
                onOpenEditor();
              }}
              className="w-full px-4 py-2.5 text-sm font-semibold text-white bg-rose-700 hover:bg-rose-800 rounded-lg transition-colors cursor-pointer"
            >
              {strings.nav.editPdfCta}
            </button>
          </div>
        </nav>
      )}
    </header>
  );
}
