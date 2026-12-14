// Browser half of dsh-multi-window-panel.
//
// Three contributions, all of them ordinary slot entries:
//   * a sidebar entry beside the shipped panels,
//   * the management page it selects in the main column,
//   * a row in a conversation's context menu.
// A window raised by either of them is a second window of this same app, so this
// module also carries the bounded correction that holds such a window on the
// conversation it was opened for.
window.__ModuleLoader__.load({
  id: 'dsh-multi-window-panel',
  factory: (require) => {
    const React = require('react');
    const h = React.createElement;
    /** Dictionary namespace owned by this plugin. */
    const NS = 'multi-window-panel';
    /** Sidebar entry id; it also addresses the main-column page. */
    const PANEL_ID = 'multi-window-panel';
    /** Exact routes the Node half serves. */
    const OPEN_ROUTE = '/api/multi-window-panel/open';
    const WINDOWS_ROUTE = '/api/multi-window-panel/windows';
    const CLOSE_ROUTE = '/api/multi-window-panel/close';
    const FOCUS_ROUTE = '/api/multi-window-panel/focus';
    const CURRENT_ROUTE = '/api/multi-window-panel/current';
    const REPORT_ROUTE = '/api/multi-window-panel/report';
    /** URL-hash key carrying the conversation a window was opened for. */
    const ANCHOR_KEY = 'dsh-window-panel';
    /** URL-hash key carrying the window's own id. */
    const WINDOW_KEY_PARAM = 'window';
    /** How often the page re-reads the window list while it is open. */
    const POLL_MS = 4000;
    /** How long a window keeps correcting a selection its own boot overwrote. */
    const CORRECT_DEADLINE_MS = 8000;
    const CORRECT_INTERVAL_MS = 300;
    const CORRECT_HOLD_MS = 3000;
    /** How many conversations the management page lists. */
    const ROW_LIMIT = 100;

    const zh = {
      'panel.title': '多窗口',
      'panel.lead': '把任意会话放进独立的原生窗口，同时看多个会话。',
      'panel.openCurrent': '打开当前会话',
      'panel.opening': '正在打开…',
      'panel.noCurrent': '还没有选中会话',
      'panel.unsupported': '当前窗口环境不支持独立窗口，请从 DSH 桌面客户端打开。',
      'windows.title': '已打开的窗口',
      'windows.untitled': '新窗口',
      'windows.meta': '打开于 {time}',
      'windows.focus': '提到前面',
      'windows.close': '关闭',
      'windows.confirmClose': '确定关闭？',
      'sessions.title': '打开一个会话',
      'sessions.empty': '还没有会话，先在左侧栏新建一个。',
      'sessions.loading': '正在读取会话列表…',
      'sessions.more': '只列出最近 {n} 个会话。',
      'sessions.untitled': '未命名会话',
      'sessions.open': '打开',
      'sessions.opened': '已开',
      'sessions.archived': '已归档',
      'sessions.running': '进行中',
      'error.open': '无法打开独立窗口，请稍后再试。',
      'error.close': '无法关闭该窗口，请在该窗口里直接关掉。',
      'menu.openInWindow': '在新独立窗口中打开此会话',
    };
    const en = {
      'panel.title': 'Windows',
      'panel.lead': 'Put any conversation in its own native window and watch several at once.',
      'panel.openCurrent': 'Open current conversation',
      'panel.opening': 'Opening…',
      'panel.noCurrent': 'No conversation is selected',
      'panel.unsupported': 'Separate windows need the DSH desktop app.',
      'windows.title': 'Open windows',
      'windows.untitled': 'New window',
      'windows.meta': 'opened {time}',
      'windows.focus': 'Bring forward',
      'windows.close': 'Close',
      'windows.confirmClose': 'Close it?',
      'sessions.title': 'Open a conversation',
      'sessions.empty': 'No conversation yet. Create one in the sidebar first.',
      'sessions.loading': 'Reading the conversation list…',
      'sessions.more': 'Showing the {n} most recent conversations.',
      'sessions.untitled': 'Untitled conversation',
      'sessions.open': 'Open',
      'sessions.opened': 'Opened',
      'sessions.archived': 'Archived',
      'sessions.running': 'Running',
      'error.open': 'Could not open the window. Try again.',
      'error.close': 'Could not close that window. Close it from its own window instead.',
      'menu.openInWindow': 'Open this conversation in a new window',
    };

    /**
     * Plugin styles, written against the host theme tokens so both themes and
     * any theme the user installs keep working.
     *
     * The page borrows the Plugins page's 960px column, its 28px heading inset,
     * and its 20px page title step, so this page reads as a sibling of the
     * shipped first-level pages instead of a foreign surface.
     */
    const CSS = [
      '.mwp-page{display:flex;width:100%;height:100%;min-width:0;min-height:0;overflow:hidden;',
      'color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base);font-size:14px;line-height:1.6}',
      '.mwp-scroll{flex:1;min-height:0;overflow:auto;scrollbar-gutter:stable}',
      '.mwp-content{display:flex;flex-direction:column;gap:24px;box-sizing:border-box;min-height:100%;',
      'max-width:calc(960px + 2 * clamp(24px,4vw,48px));margin:0 auto;padding:0 clamp(24px,4vw,48px) 48px}',
      '.mwp-head{display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;',
      'gap:16px;padding-top:28px}',
      '.mwp-head-actions{display:flex;flex-direction:column;align-items:flex-end;gap:4px}',
      '.mwp-head h1{margin:0;font-size:20px;line-height:28px;font-weight:500;letter-spacing:0}',
      '.mwp-lead{margin:6px 0 0;font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary)}',
      '.mwp-section{display:flex;flex-direction:column;gap:8px}',
      '.mwp-section-title{margin:0;font-size:13px;line-height:20px;font-weight:500;',
      'color:var(--dsw-alias-label-secondary)}',
      '.mwp-rows{display:flex;flex-direction:column;gap:4px;margin:0;padding:0;list-style:none}',
      '.mwp-row{display:flex;align-items:center;gap:12px;min-width:0;padding:10px 12px;',
      'border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md,8px);',
      'background:var(--dsw-alias-bg-layer-1)}',
      '.mwp-row-main{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1}',
      '.mwp-row-title{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px;',
      'line-height:22px;color:var(--dsw-alias-label-primary)}',
      '.mwp-row-meta{display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:12px;',
      'line-height:18px;color:var(--dsw-alias-label-tertiary)}',
      '.mwp-flag{display:inline-flex;align-items:center;gap:4px;padding:0 6px;border-radius:4px;',
      'background:var(--dsw-alias-bg-base);border:1px solid var(--dsw-alias-border-l2);',
      'font-size:11px;line-height:18px;color:var(--dsw-alias-label-secondary)}',
      '.mwp-flag-open{border-color:var(--dsw-alias-state-business-primary);',
      'color:var(--dsw-alias-state-business-primary)}',
      '.mwp-row-actions{display:flex;align-items:center;gap:8px;flex:0 0 auto}',
      '.mwp-btn{display:inline-flex;align-items:center;justify-content:center;gap:4px;box-sizing:border-box;',
      'height:28px;padding:0 10px;border:0;border-radius:var(--dsw-radius-sm,6px);background:transparent;',
      'box-shadow:inset 0 0 0 var(--dsh-hairline-width,.5px) var(--dsw-alias-border-l3);',
      'color:var(--dsw-alias-label-primary);font-size:12px;line-height:18px;font-weight:400;',
      'font-family:inherit;cursor:pointer}',
      '.mwp-btn:disabled{cursor:not-allowed;opacity:.4}',
      '@media (hover:hover){.mwp-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}}',
      '.mwp-btn:active:not(:disabled){background:var(--dsw-alias-interactive-bg-active)}',
      '.mwp-btn-primary{height:36px;padding:0 14px;border-radius:var(--dsw-radius-md,8px);',
      'background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground);',
      'box-shadow:none;font-size:14px;line-height:22px}',
      '@media (hover:hover){.mwp-btn-primary:hover:not(:disabled){',
      'background:var(--dsw-alias-button-primary-hover)}}',
      '.mwp-btn-ghost{box-shadow:none;color:var(--dsw-alias-label-secondary);padding:0 8px}',
      '.mwp-hint{margin:2px 0 0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}',
      '.mwp-error{margin:0;padding:8px 12px;border-radius:8px;font-size:13px;line-height:20px;',
      'color:var(--dsw-alias-state-error-primary);border:1px solid var(--dsw-alias-state-error-primary);',
      'background:var(--dsw-alias-bg-layer-1)}',
      '.mwp-empty{margin:0;padding:16px 12px;border-radius:8px;font-size:13px;line-height:20px;',
      'color:var(--dsw-alias-label-tertiary);border:1px dashed var(--dsw-alias-border-l2)}',
      '.mwp-notice{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);display:flex;',
      'align-items:center;gap:8px;max-width:min(520px,80vw);padding:8px 14px;border-radius:8px;',
      'border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);',
      'box-shadow:0 8px 24px rgba(0,0,0,.16);font-size:13px;line-height:20px;',
      'color:var(--dsw-alias-label-primary);pointer-events:none;z-index:2147483000}',
      '.mwp-notice-dot{width:6px;height:6px;border-radius:50%;flex:0 0 auto;',
      'background:var(--dsw-alias-state-error-primary)}',
      '.mwp-notice-dot-info{background:var(--dsw-alias-state-business-primary)}',
      '.mwp-menu-item{display:flex;align-items:center;gap:8px;width:100%;min-height:32px;',
      'padding:0 8px;border:0;border-radius:6px;background:transparent;color:inherit;',
      'font:inherit;font-size:13px;line-height:20px;text-align:left;cursor:default}',
      '.mwp-menu-item:hover,.mwp-menu-item:focus-visible{background:var(--dsw-alias-interactive-bg-hover)}',
      '.mwp-menu-icon{flex:0 0 auto;color:var(--dsw-alias-label-secondary)}',
      '@media (max-width:767px){.mwp-content{padding-inline:20px}}',
    ].join('');

    /** Empty sources keep hook call order stable when an optional service is absent. */
    const EMPTY_SELECTION = {};
    const IDLE_SELECTION = { getSnapshot: () => EMPTY_SELECTION, subscribe: () => () => {} };
    const EMPTY_LIST = { ids: [], byId: {}, phase: 'pending', projectionsBySession: {} };
    const IDLE_LIST = { getSnapshot: () => EMPTY_LIST, subscribe: () => () => {} };
    const EMPTY_WORKSPACES = { items: [], archivedSessionIds: [], pinnedSessionIds: [], state: 'idle', phase: 'pending', error: null };
    const IDLE_WORKSPACES = { getSnapshot: () => EMPTY_WORKSPACES, subscribe: () => () => {} };

    const timeFormat = (() => {
      try {
        return new Intl.DateTimeFormat(undefined, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
      } catch {
        return undefined;
      }
    })();

    /** One compact timestamp for a row's metadata line. */
    function formatTime(value) {
      const stamp = typeof value === 'number' && Number.isFinite(value) ? value : 0;
      if (stamp <= 0) return '';
      try {
        return timeFormat === undefined ? new Date(stamp).toLocaleString() : timeFormat.format(new Date(stamp));
      } catch {
        return '';
      }
    }

    /** Subscribe a component to one observable snapshot source. */
    function useSnapshot(source, fallback) {
      const subscribe = React.useCallback((listener) => {
        try {
          return source.subscribe(listener);
        } catch {
          return () => {};
        }
      }, [source]);
      const read = React.useCallback(() => {
        try {
          const value = source.getSnapshot();
          return value === undefined || value === null ? fallback : value;
        } catch {
          return fallback;
        }
      }, [source, fallback]);
      return React.useSyncExternalStore(subscribe, read, read);
    }

    /** One-line notices raised above the shell when a gesture fails. */
    function createNotices() {
      let current = null;
      let seq = 0;
      const listeners = new Set();
      const emit = () => {
        for (const listener of listeners) listener();
      };
      return {
        subscribe(listener) {
          listeners.add(listener);
          return () => {
            listeners.delete(listener);
          };
        },
        read() {
          return current;
        },
        publish(text) {
          current = { text, kind: 'error', seq: ++seq };
          emit();
        },
        /**
         * Report a gesture that is merely slow rather than failed.
         * @param text - localized one-line message.
         */
        publishInfo(text) {
          current = { text, kind: 'info', seq: ++seq };
          emit();
        },
        clear() {
          if (current === null) return;
          current = null;
          emit();
        },
      };
    }

    /**
     * The open windows this Host reports, shared by the page and the context
     * menu row so both see the same list and one failure surface.
     */
    function createWindowClient(t, notices) {
      let state = { windows: [], busy: null, error: null };
      const listeners = new Set();
      const set = (patch) => {
        state = { ...state, ...patch };
        for (const listener of listeners) listener();
      };
      const request = async (path) => {
        const response = await fetch(path, {
          headers: { accept: 'application/json' },
          credentials: 'same-origin',
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) {
          const failure = new Error(typeof body.error === 'string' ? body.error : `HTTP ${response.status}`);
          failure.status = response.status;
          failure.detail = typeof body.hint === 'string' && body.hint !== ''
            ? body.hint
            : (typeof body.error === 'string' ? body.error : '');
          throw failure;
        }
        return body;
      };
      /**
       * Tell the Host what this page observed, so a failure that never reached a
       * host handler can still be read from `/api/multi-window-panel/diag`.
       */
      const report = (kind, status, message, detail) => {
        try {
          void fetch(REPORT_ROUTE, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({
              kind,
              status: typeof status === 'number' ? status : null,
              error: String(message ?? ''),
              detail: String(detail ?? ''),
              url: kind === 'open' ? OPEN_ROUTE : kind === 'close' ? CLOSE_ROUTE : WINDOWS_ROUTE,
            }),
          }).catch(() => {});
        } catch {
          // Reporting is a diagnostic; it must never change what the user sees.
        }
      };
      return {
        subscribe(listener) {
          listeners.add(listener);
          return () => {
            listeners.delete(listener);
          };
        },
        read() {
          return state;
        },
        /**
         * Record one observed event for `/api/multi-window-panel/diag`.
         *
         * A window's own rendering and the correction that holds it on a
         * conversation cannot be inspected from a terminal, so the window says
         * what it did; nothing here changes what a user sees.
         */
        report(kind, detail) {
          report(kind, null, '', detail);
        },
        async refresh() {
          try {
            const body = await request(WINDOWS_ROUTE);
            // A poll only refreshes the list: clearing the error here would erase
            // a failure message the user has not read yet.
            set({ windows: Array.isArray(body.windows) ? body.windows : [] });
          } catch {
            // A failed poll keeps the previous list: the next one may succeed.
          }
        },
        async open(sessionId, title) {
          set({ busy: sessionId ?? 'current' });
          try {
            const query = new URLSearchParams();
            if (typeof sessionId === 'string' && sessionId !== '') query.set('session', sessionId);
            if (typeof title === 'string' && title !== '') query.set('title', title);
            const search = query.toString();
            const body = await request(search === '' ? OPEN_ROUTE : `${OPEN_ROUTE}?${search}`);
            set({ windows: Array.isArray(body.windows) ? body.windows : state.windows, error: null });
            return true;
          } catch (error) {
            console.error('multi-window-panel: cannot open the window', error);
            report('open', error.status, error.message, error.detail);
            // A 503 says this environment cannot raise a window at all, which
            // retrying will never fix; anything else is worth another try.
            const detail = typeof error.detail === 'string' && error.detail !== '' && error.detail !== error.message
              ? `（${error.detail}）`
              : '';
            const text = error.status === 503
              ? t('panel.unsupported')
              : `${t('error.open')}${detail}`;
            set({ error: text });
            notices.publish(text);
            return false;
          } finally {
            set({ busy: null });
          }
        },
        async close(key) {
          try {
            const body = await request(`${CLOSE_ROUTE}?${new URLSearchParams({ key }).toString()}`);
            set({ windows: Array.isArray(body.windows) ? body.windows : [], error: null });
            if (body.closed === false) {
              // The window outlived the close request: say so instead of letting
              // its row vanish while it is still on screen.
              const text = t('error.close');
              set({ error: text });
              notices.publish(text);
            }
          } catch (error) {
            console.error('multi-window-panel: cannot close the window', error);
            report('close', error.status, error.message, error.detail);
            set({ error: t('error.close') });
            notices.publish(t('error.close'));
          }
        },
        async focus(key) {
          try {
            const body = await request(`${FOCUS_ROUTE}?${new URLSearchParams({ key }).toString()}`);
            if (body.focused !== true) {
              // The window is gone: refresh so its row disappears honestly.
              set({ windows: Array.isArray(body.windows) ? body.windows : state.windows });
            }
          } catch (error) {
            console.error('multi-window-panel: cannot focus the window', error);
            report('focus', error.status, error.message, error.detail);
            set({ error: t('error.open') });
            notices.publish(t('error.open'));
          }
        },
      };
    }

    /**
     * Decorative panel glyph: two offset windows, drawn as the shipped panel
     * entries draw theirs — pure `currentColor` strokes, no fill, so the row's
     * own hover and selected backgrounds show through.
     */
    function PanelIcon(props) {
      const size = typeof props.size === 'number' ? props.size : 18;
      return h('svg', {
        width: size, height: size, viewBox: '0 0 16 16', fill: 'none',
        'aria-hidden': true, focusable: 'false',
      }, [
        h('rect', {
          key: 'back', x: 1.5, y: 1.5, width: 7.6, height: 6, rx: 1.3,
          stroke: 'currentColor', strokeWidth: 1.25, strokeOpacity: 0.5,
        }),
        h('rect', {
          key: 'front', x: 6.9, y: 6.9, width: 7.6, height: 7.6, rx: 1.3,
          stroke: 'currentColor', strokeWidth: 1.25,
        }),
      ]);
    }

    /** Decorative glyph for the context-menu row: a window leaving its frame. */
    function OpenGlyph() {
      return h('svg', {
        className: 'mwp-menu-icon', width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none',
        'aria-hidden': true, focusable: 'false',
      }, [
        h('path', {
          key: 'frame', d: 'M3 3.5h5.2M3 3.5v9h9V8.2',
          stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round',
        }),
        h('path', {
          key: 'arrow', d: 'M8.6 7.4 13 3m0 0H9.8M13 3v3.2',
          stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round',
        }),
      ]);
    }

    /** The management page: open windows above the conversations that can open one. */
    function createPanel(ctx, client) {
      const t = ctx.locale.bind(NS);
      const sessions = ctx.get('sessions');
      const workspaces = ctx.get('workspaces');
      const uiWorkspace = ctx.get('uiWorkspace');
      const sessionSource = sessions !== undefined && sessions.list !== undefined ? sessions.list : IDLE_LIST;
      const workspaceSource = workspaces !== undefined && workspaces.list !== undefined ? workspaces.list : IDLE_WORKSPACES;
      const selectionSource = uiWorkspace !== undefined && uiWorkspace.selection !== undefined
        ? uiWorkspace.selection
        : IDLE_SELECTION;

      function Panel() {
        const list = useSnapshot(sessionSource, EMPTY_LIST);
        const workspaceState = useSnapshot(workspaceSource, EMPTY_WORKSPACES);
        const selection = useSnapshot(selectionSource, EMPTY_SELECTION);
        const state = React.useSyncExternalStore(client.subscribe, client.read);
        const current = typeof selection.sessionId === 'string' ? selection.sessionId : undefined;
        const ready = list.phase === 'ready';
        // One armed close: clicking Close asks once, then closes on the next
        // click, so a stray press never kills a window with unsent text in it.
        const [confirming, setConfirming] = React.useState(null);

        React.useEffect(() => {
          if (confirming === null) return undefined;
          const timer = setTimeout(() => {
            setConfirming(null);
          }, 4000);
          return () => {
            clearTimeout(timer);
          };
        }, [confirming]);

        React.useEffect(() => {
          client.refresh();
          const timer = setInterval(() => {
            client.refresh();
          }, POLL_MS);
          return () => {
            clearInterval(timer);
          };
        }, []);

        const rows = React.useMemo(() => {
          const archived = new Set(Array.isArray(workspaceState.archivedSessionIds) ? workspaceState.archivedSessionIds : []);
          const items = [];
          for (const id of Array.isArray(list.ids) ? list.ids : []) {
            const summary = list.byId === undefined ? undefined : list.byId[id];
            if (summary === undefined || summary === null) continue;
            const title = typeof summary.displayTitle === 'string' && summary.displayTitle !== ''
              ? summary.displayTitle
              : (typeof summary.title === 'string' && summary.title !== '' ? summary.title : t('sessions.untitled'));
            items.push({
              id,
              title,
              updatedAt: summary.updatedAt,
              running: summary.running === true,
              archived: archived.has(id),
            });
          }
          items.sort((left, right) => (right.updatedAt || 0) - (left.updatedAt || 0));
          return items.slice(0, ROW_LIMIT);
        }, [list, workspaceState]);

        const openedBy = React.useMemo(() => {
          const map = new Map();
          for (const entry of state.windows) {
            if (typeof entry.sessionId === 'string') map.set(entry.sessionId, entry);
          }
          return map;
        }, [state.windows]);

        const currentTitle = current === undefined || list.byId === undefined || list.byId[current] === undefined
          ? undefined
          : list.byId[current].displayTitle;

        /** A window's row shows the conversation's current name, not the one it was opened with. */
        const windowTitle = (entry) => {
          const summary = typeof entry.sessionId === 'string' && list.byId !== undefined
            ? list.byId[entry.sessionId]
            : undefined;
          const live = summary === undefined || summary === null ? undefined : summary.displayTitle;
          if (typeof live === 'string' && live !== '') return live;
          return typeof entry.title === 'string' && entry.title !== '' ? entry.title : t('windows.untitled');
        };

        const openWindows = state.windows.length === 0 ? null : h('section', { className: 'mwp-section' }, [
          h('h2', { key: 'title', className: 'mwp-section-title' }, t('windows.title')),
          h('ul', { key: 'rows', className: 'mwp-rows' }, state.windows.map((entry) => h('li', {
            key: `window:${entry.key}`,
            className: 'mwp-row',
          }, [
            h('div', { key: 'main', className: 'mwp-row-main' }, [
              h('span', { key: 'title', className: 'mwp-row-title' }, windowTitle(entry)),
              h('span', { key: 'meta', className: 'mwp-row-meta' },
                t('windows.meta', { time: formatTime(entry.startedAt) })),
            ]),
            h('div', { key: 'actions', className: 'mwp-row-actions' }, [
              h('button', {
                key: 'focus', type: 'button', className: 'mwp-btn',
                disabled: state.busy !== null,
                onClick: () => {
                  void client.focus(entry.key);
                },
              }, t('windows.focus')),
              h('button', {
                key: 'close', type: 'button', className: 'mwp-btn mwp-btn-ghost',
                onClick: () => {
                  if (confirming !== entry.key) {
                    setConfirming(entry.key);
                    return;
                  }
                  setConfirming(null);
                  void client.close(entry.key);
                },
              }, confirming === entry.key ? t('windows.confirmClose') : t('windows.close')),
            ]),
          ]))),
        ]);

        const conversationRows = !ready
          ? h('p', { className: 'mwp-empty' }, t('sessions.loading'))
          : rows.length === 0
          ? h('p', { className: 'mwp-empty' }, t('sessions.empty'))
          : h('ul', { className: 'mwp-rows' }, rows.map((row) => {
            const opened = openedBy.get(row.id);
            return h('li', { key: `session:${row.id}`, className: 'mwp-row' }, [
              h('div', { key: 'main', className: 'mwp-row-main' }, [
                h('span', { key: 'title', className: 'mwp-row-title' }, row.title),
                h('span', { key: 'meta', className: 'mwp-row-meta' }, [
                  h('span', { key: 'time' }, formatTime(row.updatedAt)),
                  row.running ? h('span', { key: 'running', className: 'mwp-flag' }, t('sessions.running')) : null,
                  row.archived ? h('span', { key: 'archived', className: 'mwp-flag' }, t('sessions.archived')) : null,
                  opened !== undefined
                    ? h('span', { key: 'opened', className: 'mwp-flag mwp-flag-open' }, t('sessions.opened'))
                    : null,
                ]),
              ]),
              h('div', { key: 'actions', className: 'mwp-row-actions' }, row.archived ? null :
                h('button', {
                  type: 'button',
                  className: 'mwp-btn',
                  disabled: state.busy !== null,
                  onClick: () => {
                    void client.open(row.id, row.title);
                  },
                }, opened !== undefined ? t('windows.focus') : t('sessions.open'))),
            ]);
          }));

        return h('div', { className: 'mwp-page' },
          h('div', { className: 'mwp-scroll' },
            h('div', { className: 'mwp-content' }, [
              h('header', { key: 'head', className: 'mwp-head' }, [
                h('div', { key: 'text' }, [
                  h('h1', { key: 'h1' }, t('panel.title')),
                  h('p', { key: 'lead', className: 'mwp-lead' }, t('panel.lead')),
                ]),
                h('div', { key: 'actions', className: 'mwp-head-actions' }, [
                  h('button', {
                    key: 'open',
                    type: 'button',
                    className: 'mwp-btn mwp-btn-primary',
                    'aria-busy': state.busy !== null ? 'true' : undefined,
                    disabled: current === undefined || state.busy !== null,
                    onClick: () => {
                      if (current === undefined) return;
                      void client.open(current, currentTitle);
                    },
                  }, state.busy !== null ? t('panel.opening') : t('panel.openCurrent')),
                  // A disabled button cannot show a tooltip, so the reason it is
                  // unavailable is stated beside it.
                  current === undefined
                    ? h('span', { key: 'hint', className: 'mwp-hint' }, t('panel.noCurrent'))
                    : null,
                ]),
              ]),
              state.error === null ? null : h('p', { key: 'error', className: 'mwp-error', role: 'status' }, state.error),
              openWindows,
              h('section', { key: 'sessions', className: 'mwp-section' }, [
                h('h2', { key: 'title', className: 'mwp-section-title' }, t('sessions.title')),
                conversationRows,
                ready && rows.length >= ROW_LIMIT
                  ? h('p', { key: 'more', className: 'mwp-hint' }, t('sessions.more', { n: String(ROW_LIMIT) }))
                  : null,
              ]),
            ])));
      }
      return Panel;
    }

    /** The context-menu row that raises the conversation it was opened on. */
    function createMenuItem(ctx, client, notices) {
      const t = ctx.locale.bind(NS);
      function OpenInWindowMenuItem(props) {
        const menuState = props.useMenuOpenState();
        const closeMenu = typeof menuState?.[1] === 'function' ? menuState[1] : undefined;
        return h('button', {
          type: 'button',
          role: 'menuitem',
          className: 'mwp-menu-item',
          onClick: () => {
            if (closeMenu !== undefined) closeMenu(false);
            // The menu closes on selection, so the window's first load — which
            // materialises the runtime — would otherwise look like nothing
            // happened for a second or two.
            notices.publishInfo(t('panel.opening'));
            void client.open(props.sessionId, props.displayTitle);
          },
        }, [h(OpenGlyph, { key: 'icon' }), h('span', { key: 'label' }, t('menu.openInWindow'))]);
      }
      return OpenInWindowMenuItem;
    }

    /** The notice surface for gestures raised outside the management page. */
    function createNoticeView(notices) {
      function Notice() {
        const notice = React.useSyncExternalStore(notices.subscribe, notices.read);
        const seq = notice === null ? undefined : notice.seq;
        React.useEffect(() => {
          if (seq === undefined) return undefined;
          const timer = setTimeout(() => {
            notices.clear();
          }, 6000);
          return () => {
            clearTimeout(timer);
          };
        }, [seq]);
        if (notice === null) return null;
        return h('div', { className: 'mwp-notice', role: 'status' }, [
          h('span', {
            key: 'dot',
            className: notice.kind === 'info' ? 'mwp-notice-dot mwp-notice-dot-info' : 'mwp-notice-dot',
          }),
          h('span', { key: 'text' }, notice.text),
        ]);
      }
      return Notice;
    }

    /** The conversation a window was opened for, if this window is one. */
    function anchoredSessionId() {
      if (typeof location === 'undefined') return undefined;
      try {
        const value = new URLSearchParams(location.hash.slice(1)).get(ANCHOR_KEY);
        return typeof value === 'string' && value !== '' ? value : undefined;
      } catch {
        return undefined;
      }
    }

    /** This window's own id, which the Host put in its address. */
    function windowKeyFromHash() {
      if (typeof location === 'undefined') return undefined;
      try {
        const value = new URLSearchParams(location.hash.slice(1)).get(WINDOW_KEY_PARAM);
        return typeof value === 'string' && value !== '' ? value : undefined;
      } catch {
        return undefined;
      }
    }

    /**
     * Drop the conversation this window was opened for from its address.
     *
     * The anchor is a starting instruction, not a mode: once the window holds
     * the conversation — or the reader chooses another one — a reload must open
     * whatever this window shows now, not drag it back to the conversation it
     * was born with. Only the window id stays.
     */
    function dropAnchor() {
      if (typeof location === 'undefined' || typeof history === 'undefined') return;
      try {
        const params = new URLSearchParams(location.hash.slice(1));
        if (!params.has(ANCHOR_KEY)) return;
        params.delete(ANCHOR_KEY);
        params.delete('title');
        const rest = params.toString();
        history.replaceState(null, '', `${location.pathname}${location.search}${rest === '' ? '' : `#${rest}`}`);
      } catch {
        // A blocked history call only costs a future reload's default.
      }
    }

    /**
     * Keep this window named after the conversation it currently shows, and tell
     * the Host when that changes.
     *
     * The title the window was opened with is only a placeholder: it cannot know
     * about a later rename, and the host's own page title is generic. It also
     * stops being true the moment the reader switches conversations, so both the
     * title and the Host's record follow the *selected* conversation instead.
     * @param publish - reports the conversation this window now shows.
     * @returns a disposer that removes the subscriptions and timers.
     */
    function followSelection(ctx, publish) {
      const sessions = ctx.get('sessions');
      const uiWorkspace = ctx.get('uiWorkspace');
      if (sessions === undefined || uiWorkspace === undefined || typeof document === 'undefined') return undefined;
      const selection = uiWorkspace.selection;
      let lastId;
      const applySelection = () => {
        try {
          const id = selection === undefined ? undefined : selection.getSnapshot().sessionId;
          const summary = typeof id !== 'string' ? undefined : sessions.list.getSnapshot().byId[id];
          const title = summary === undefined ? undefined : summary.displayTitle;
          if (typeof title === 'string' && title !== '' && document.title !== title) document.title = title;
          if (id !== lastId) {
            lastId = id;
            publish(typeof id === 'string' ? id : '', typeof title === 'string' ? title : '');
          }
        } catch {
          // A list that is not ready yet leaves the placeholder title in place.
        }
      };
      // The page's own title lands while it boots and would otherwise win, so
      // the name is reasserted a few times after load.
      const timers = [];
      for (const delay of [300, 1000, 2500, 6000, 12000]) timers.push(setTimeout(applySelection, delay));
      let unsubscribeSelection = () => {};
      if (selection !== undefined) {
        try {
          unsubscribeSelection = selection.subscribe(applySelection);
        } catch {
          unsubscribeSelection = () => {};
        }
      }
      let unsubscribeList = () => {};
      try {
        unsubscribeList = sessions.list.subscribe(applySelection);
      } catch {
        unsubscribeList = () => {};
      }
      applySelection();
      return () => {
        for (const timer of timers) clearTimeout(timer);
        unsubscribeSelection();
        unsubscribeList();
      };
    }

    /**
     * Hold this window on the conversation it was opened for.
     *
     * A window raised from the management page keeps no stored selection of its
     * own, so boot navigation restores a default conversation after the first
     * switch and overwrites it. The correction therefore repeats while the
     * anchored id is not selected, stops once it has held long enough, stops on
     * the first real gesture — a deliberate switch is never taken back — and
     * gives up at the deadline instead of fighting forever.
     * @returns a disposer that removes every subscription and listener.
     */
    function followAnchor(ctx, sessionId, report) {
      const sessions = ctx.get('sessions');
      const uiWorkspace = ctx.get('uiWorkspace');
      if (sessions === undefined || uiWorkspace === undefined) return undefined;
      const selection = uiWorkspace.selection;
      const startedAt = Date.now();
      let timer;
      let armed = false;
      let stableSince;
      let done = false;
      let running = false;

      const selected = () => {
        if (selection === undefined) return false;
        try {
          return selection.getSnapshot()?.sessionId === sessionId;
        } catch {
          return false;
        }
      };
      const stop = () => {
        if (timer !== undefined) clearTimeout(timer);
        timer = undefined;
      };
      const finish = () => {
        if (done) return;
        done = true;
        stop();
        // The anchor has done its job, or no longer can: from here this window
        // belongs to whatever the reader selects.
        dropAnchor();
      };
      function schedule() {
        if (done) return;
        stop();
        timer = setTimeout(step, CORRECT_INTERVAL_MS);
      }
      function step() {
        if (done || running) return;
        running = true;
        try {
          const now = Date.now();
          if (!armed) {
            const list = sessions.list.getSnapshot();
            if (list.phase !== 'ready') return schedule();
            if (list.byId[sessionId] === undefined) {
              console.warn(`multi-window-panel: unknown session ${sessionId}`);
              report('anchor-unknown', sessionId);
              return finish();
            }
            armed = true;
            report('anchor-armed', sessionId);
          }
          if (selected()) {
            if (stableSince === undefined) stableSince = now;
            if (now - stableSince >= CORRECT_HOLD_MS) {
              report('anchor-held', sessionId);
              return finish();
            }
          } else {
            stableSince = undefined;
            if (selection === undefined && now - startedAt >= CORRECT_HOLD_MS) {
              report('anchor-unverifiable', sessionId);
              return finish();
            }
            uiWorkspace.openSession(sessionId);
          }
          if (now - startedAt >= CORRECT_DEADLINE_MS) {
            report('anchor-expired', sessionId);
            return finish();
          }
          return schedule();
        } catch (error) {
          // A switch can fail while the conversation is still being retained;
          // the deadline bounds the retries, so a real failure stops quietly.
          if (Date.now() - startedAt >= CORRECT_DEADLINE_MS) {
            console.warn(`multi-window-panel: cannot hold session ${sessionId}`, error);
            return finish();
          }
          return schedule();
        } finally {
          running = false;
        }
      }

      const yieldToReader = () => finish();
      if (typeof document !== 'undefined') {
        document.addEventListener('pointerdown', yieldToReader, { capture: true, once: true });
        document.addEventListener('keydown', yieldToReader, { capture: true, once: true });
      }
      // A selection change is what a boot overwrite looks like; reacting to it
      // instead of waiting for the next tick keeps the correction immediate.
      let unsubscribe = () => {};
      if (selection !== undefined) {
        try {
          unsubscribe = selection.subscribe(() => {
            if (!done && armed && !selected()) schedule();
          });
        } catch {
          unsubscribe = () => {};
        }
      }
      schedule();
      return () => {
        finish();
        unsubscribe();
        if (typeof document !== 'undefined') {
          document.removeEventListener('pointerdown', yieldToReader, { capture: true });
          document.removeEventListener('keydown', yieldToReader, { capture: true });
        }
      };
    }

    /**
     * Required services: the slot registry, the dictionaries, and the two
     * Session faces. `sessions` and `uiWorkspace` are hard dependencies on
     * purpose: a freshly opened window reaches `apply` before the shell has
     * provisioned them, and reading them once with `ctx.get` at that moment
     * yields `undefined` — which is exactly why a window would silently fail to
     * hold its conversation.
     */
    const inject = ['slots', 'locale', 'sessions', 'uiWorkspace'];

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'multi-window-panel: dictionaries');
      ctx.effect(() => {
        const element = document.createElement('style');
        element.setAttribute('data-dsh-multi-window-panel', '');
        element.textContent = CSS;
        document.head.appendChild(element);
        return () => {
          element.remove();
        };
      }, 'multi-window-panel: styles');

      const t = ctx.locale.bind(NS);
      const notices = createNotices();
      const client = createWindowClient(t, notices);
      const Panel = createPanel(ctx, client);
      const MenuItem = createMenuItem(ctx, client, notices);
      const Notice = createNoticeView(notices);

      ctx.slots.inject('shell.overlay', () => ctx.slots.register({
        name: 'shell.overlay',
        id: 'multi-window-panel.notice',
        inject: () => ({}),
      }, Notice));

      ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main',
        key: PANEL_ID,
        locale: NS,
      }, Panel));

      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: 15,
        locale: NS,
        label: () => t('panel.title'),
      }, PanelIcon));

      ctx.slots.inject('sidebar.workspaces.session.menu.item', () => ctx.slots.register({
        name: 'sidebar.workspaces.session.menu.item',
        id: 'multi-window-panel.open',
        order: 505,
        locale: NS,
        inject: () => ({}),
      }, MenuItem));

      // A window is the only page that carries a window id: everything below
      // runs there, not in the main page.
      const windowKey = windowKeyFromHash();
      const anchored = anchoredSessionId();
      if (windowKey !== undefined) {
        /** Report the conversation this window shows, so its row stays truthful. */
        const publishCurrent = (sessionId, title) => {
          try {
            void fetch(CURRENT_ROUTE, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              credentials: 'same-origin',
              body: JSON.stringify({ key: windowKey, sessionId, title }),
            }).catch(() => {});
          } catch {
            // Reporting is bookkeeping; it must never disturb the window.
          }
        };
        ctx.effect(() => followSelection(ctx, publishCurrent), 'multi-window-panel: window title');
      }
      if (anchored !== undefined) {
        // The window's own view is invisible from outside; this line and the
        // reports inside `followAnchor` are what `/diag` reads back.
        client.report('anchored', `${anchored} hash=${typeof location === 'undefined' ? '' : location.hash.slice(0, 120)}`);
        ctx.effect(() => followAnchor(ctx, anchored, (kind, detail) => {
          client.report(kind, detail);
        }), 'multi-window-panel: anchored session');
      }
    }

    return {
      apply,
      inject,
    };
  },
});
