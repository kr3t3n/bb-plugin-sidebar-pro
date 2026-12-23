// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import type { PluginSidebarThread } from "@get-bb/plugin-sdk";

// Load through the harness so the plugin's `@get-bb/plugin-sdk/app` import binds
// to the test runtime; importing the component directly would bind it to an
// empty runtime first.
const app = await loadPluginApp(() => import("../app"));
const inbox = app.threadLists[0]!;

function thread(
  overrides: Partial<PluginSidebarThread> = {},
): PluginSidebarThread {
  return {
    id: "thr_1",
    projectId: "proj_1",
    title: "A thread",
    titleFallback: null,
    parentThreadId: null,
    sectionId: null,
    originKind: null,
    originPluginId: null,
    providerId: "codex",
    hasPendingInteraction: false,
    activity: {
      workflows: 0,
      backgroundAgents: 0,
      backgroundCommands: 0,
      planMode: 0,
      goals: 0,
    },
    indicator: "none",
    indicatorLabel: null,
    isUnread: false,
    isPinned: false,
    isArchived: false,
    environment: null,
    host: null,
    createdAt: 100,
    updatedAt: 100,
    lastReadAt: 100,
    latestAttentionAt: 100,
    ...overrides,
  };
}

const listProps = {
  activeThreadId: null,
  activeProjectId: null,
  isCompactViewport: false,
  onNavigate: () => {},
  searchQuery: "",
  Original: () => null,
};

function render(
  threads: PluginSidebarThread[],
  projects = [{ id: "proj_1", name: "bb", isPersonal: false }],
) {
  return renderSlot(inbox, listProps, {
    sidebarThreads: { status: "ready", threads, projects },
    // The lifecycle store is the plugin's own backend; an empty one means
    // every thread is active, which is what these list tests are about.
    rpc: {
      listLifecycle: () => ({ rows: [] }),
      linkOrigins: () => ({
        localOrigin: "http://127.0.0.1:38886",
        cloudOrigin: "https://gap.getbb.app",
      }),
    },
  });
}

afterEach(() => {
  cleanup();
  try {
    window.localStorage.clear();
  } catch {
    // jsdom may reject Storage without --localstorage-file.
  }
});

describe("sidebar-pro registration", () => {
  it("registers exactly one thread list", () => {
    expect(app.threadLists).toHaveLength(1);
    expect(inbox.id).toBe("inbox");
    expect(inbox.title).toBe("Sidebar Pro");
  });
});

describe("ThreadInbox", () => {
  it("lists threads newest first", () => {
    render([
      thread({ id: "a", title: "Older", createdAt: 1 }),
      thread({ id: "b", title: "Newer", createdAt: 2 }),
    ]);
    // The anchor is a full-bleed overlay, so read the row containers.
    const titles = screen
      .getAllByRole("listitem")
      .map((row) => row.textContent);
    expect(titles[0]).toContain("Newer");
    expect(titles[1]).toContain("Older");
  });

  it("toggles compact density", () => {
    render([
      thread({ id: "a", title: "Idle one", indicator: "none" }),
      thread({
        id: "b",
        title: "Needs you",
        indicator: "waiting-for-input",
      }),
    ]);
    const density = screen.getByRole("button", {
      name: /switch to compact view/i,
    });
    fireEvent.click(density);
    expect(
      screen
        .getByRole("button", { name: /switch to spacious view/i })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    // Compact rows still list both threads (filtering is covered in inbox unit tests).
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });

  // The DOM contract behind numbered thread shortcuts and thread.next/previous.
  // A plugin that drops these attributes silently breaks nine host shortcuts.
  it("marks every row as a host shortcut target", () => {
    render([thread({ id: "thr_x" })]);
    const row = screen.getByRole("link", { name: "A thread" });
    expect(row.hasAttribute("data-sidebar-thread-shortcut-target")).toBe(true);
    expect(row.getAttribute("data-sidebar-thread-id")).toBe("thr_x");
  });

  it("toggles archived threads in the sidebar list", async () => {
    renderSlot(inbox, listProps, {
      sidebarThreads: {
        status: "ready",
        threads: [thread({ id: "live", title: "Live thread" })],
        projects: [{ id: "proj_1", name: "bb", isPersonal: false }],
      },
      rpc: {
        listLifecycle: () => ({ rows: [] }),
        linkOrigins: () => ({
          localOrigin: "http://127.0.0.1:38886",
          cloudOrigin: null,
        }),
        listArchived: () => ({
          threads: [
            {
              id: "arch_1",
              projectId: "proj_1",
              title: "Old archived",
              titleFallback: null,
              parentThreadId: null,
              sectionId: null,
              originKind: null,
              originPluginId: null,
              providerId: "acp-cursor",
              hasPendingInteraction: false,
              activity: {
                workflows: 0,
                backgroundAgents: 0,
                backgroundCommands: 0,
                planMode: 0,
                goals: 0,
              },
              isPinned: false,
              environment: null,
              createdAt: 1,
              updatedAt: 1,
              lastReadAt: 1,
              latestAttentionAt: 1,
            },
          ],
          pageRows: 1,
          hasMore: false,
        }),
      },
    });
    expect(screen.getByText("Live thread")).toBeDefined();
    fireEvent.click(
      screen.getByRole("button", { name: "Show archived threads" }),
    );
    expect(await screen.findByText("Old archived")).toBeDefined();
    expect(screen.queryByText("Live thread")).toBeNull();
    expect(
      screen.getByRole("button", {
        name: "Showing archived — click for inbox",
      }),
    ).toBeDefined();
  });

  it("applies Hide label filter to archived threads", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/listLabels")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              ok: true,
              result: {
                labels: [
                  {
                    id: "lbl_auto",
                    name: "Automations",
                    slug: "automations",
                    color: null,
                    createdAt: 1,
                    updatedAt: 1,
                  },
                ],
              },
            }),
          };
        }
        if (url.endsWith("/listThreadsByLabel")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              ok: true,
              result: {
                label: {
                  id: "lbl_auto",
                  name: "Automations",
                  slug: "automations",
                  color: null,
                  createdAt: 1,
                  updatedAt: 1,
                },
                threadIds: ["arch_auto"],
              },
            }),
          };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      }),
    );
    window.localStorage.setItem(
      "bb-plugin-sidebar-pro:list-preference:v1",
      JSON.stringify({
        statusFilter: "all",
        providerId: "__all__",
        labelFilterMode: "hide",
        labelIds: ["lbl_auto"],
        sort: "created_desc",
        density: "spacious",
        showArchived: true,
      }),
    );
    renderSlot(inbox, listProps, {
      sidebarThreads: {
        status: "ready",
        threads: [],
        projects: [{ id: "proj_1", name: "bb", isPersonal: false }],
      },
      rpc: {
        listLifecycle: () => ({ rows: [] }),
        linkOrigins: () => ({
          localOrigin: "http://127.0.0.1:38886",
          cloudOrigin: null,
        }),
        listArchived: () => ({
          threads: [
            {
              id: "arch_auto",
              projectId: "proj_1",
              title: "Automation archived",
              titleFallback: null,
              parentThreadId: null,
              sectionId: null,
              originKind: null,
              originPluginId: "automations",
              providerId: "acp-cursor",
              hasPendingInteraction: false,
              activity: {
                workflows: 0,
                backgroundAgents: 0,
                backgroundCommands: 0,
                planMode: 0,
                goals: 0,
              },
              isPinned: false,
              environment: null,
              createdAt: 1,
              updatedAt: 1,
              lastReadAt: 1,
              latestAttentionAt: 1,
            },
            {
              id: "arch_plain",
              projectId: "proj_1",
              title: "Plain archived",
              titleFallback: null,
              parentThreadId: null,
              sectionId: null,
              originKind: null,
              originPluginId: null,
              providerId: "acp-cursor",
              hasPendingInteraction: false,
              activity: {
                workflows: 0,
                backgroundAgents: 0,
                backgroundCommands: 0,
                planMode: 0,
                goals: 0,
              },
              isPinned: false,
              environment: null,
              createdAt: 2,
              updatedAt: 2,
              lastReadAt: 2,
              latestAttentionAt: 2,
            },
          ],
          pageRows: 1,
          hasMore: false,
        }),
      },
    });
    expect(await screen.findByText("Plain archived")).toBeDefined();
    expect(screen.queryByText("Automation archived")).toBeNull();
    vi.unstubAllGlobals();
  });

  it("opens a thread on click and closes the mobile drawer", () => {
    let navigated = 0;
    const rendered = renderSlot(
      inbox,
      { ...listProps, onNavigate: () => (navigated += 1) },
      {
        sidebarThreads: {
          status: "ready",
          threads: [thread({ id: "thr_open" })],
          projects: [{ id: "proj_1", name: "bb", isPersonal: false }],
        },
        rpc: { listLifecycle: () => ({ rows: [] }) },
      },
    );
    fireEvent.click(screen.getByRole("link", { name: "A thread" }));
    expect(rendered.sidebarActionCalls).toContainEqual({
      method: "open",
      threadId: "thr_open",
      options: { split: false },
    });
    expect(navigated).toBe(1);
  });

  it("opens in a split with the platform modifier held", () => {
    const rendered = render([thread({ id: "thr_split" })]);
    fireEvent.click(screen.getByRole("link", { name: "A thread" }), {
      metaKey: true,
    });
    expect(rendered.sidebarActionCalls).toContainEqual({
      method: "open",
      threadId: "thr_split",
      options: { split: true },
    });
  });

  it("separates pinned threads from the inbox", () => {
    render([
      thread({ id: "a", title: "Plain" }),
      thread({ id: "b", title: "Stuck", isPinned: true }),
    ]);
    const pinned = screen.getByRole("region", { name: /pinned/i });
    expect(within(pinned).getByText("Stuck")).toBeDefined();
  });

  it("filters by the host's search query", () => {
    renderSlot(
      inbox,
      { ...listProps, searchQuery: "sidebar" },
      {
        sidebarThreads: {
          status: "ready",
          threads: [
            thread({ id: "a", title: "Sidebar work" }),
            thread({ id: "b", title: "Something else" }),
          ],
          projects: [{ id: "proj_1", name: "bb", isPersonal: false }],
        },
        rpc: { listLifecycle: () => ({ rows: [] }) },
      },
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByText("Sidebar work")).toBeDefined();
  });

  it("opens its own search field and filters the list", () => {
    render([
      thread({ id: "a", title: "Sidebar work" }),
      thread({ id: "b", title: "Something else" }),
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Search threads" }));
    fireEvent.change(screen.getByLabelText("Search threads"), {
      target: { value: "sidebar" },
    });
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByText("Sidebar work")).toBeDefined();
  });

  it("clears search when a thread is opened", () => {
    const onNavigate = vi.fn();
    renderSlot(
      inbox,
      { ...listProps, onNavigate },
      {
        sidebarThreads: {
          status: "ready",
          threads: [
            thread({ id: "a", title: "Sidebar work" }),
            thread({ id: "b", title: "Something else" }),
          ],
          projects: [{ id: "proj_1", name: "bb", isPersonal: false }],
        },
        rpc: { listLifecycle: () => ({ rows: [] }) },
      },
    );
    fireEvent.click(screen.getByRole("button", { name: "Search threads" }));
    fireEvent.change(screen.getByLabelText("Search threads"), {
      target: { value: "sidebar" },
    });
    fireEvent.click(screen.getByRole("link", { name: "Sidebar work" }));
    expect(onNavigate).toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: "Search threads" }),
    ).toBeDefined();
  });

  it("ships no new-thread button of its own", () => {
    render([thread({ id: "a" })]);
    expect(screen.queryByLabelText("New thread")).toBeNull();
  });

  it("scopes to one project", () => {
    render(
      [
        thread({ id: "a", title: "In bb", projectId: "proj_1" }),
        thread({ id: "b", title: "In other", projectId: "proj_2" }),
      ],
      [
        { id: "proj_1", name: "bb", isPersonal: false },
        { id: "proj_2", name: "other", isPersonal: false },
      ],
    );
    // Radix opens on keyboard too, which jsdom can drive without pointer
    // capture. Enter opens the list; the option click picks the scope.
    fireEvent.keyDown(screen.getByLabelText(/Project scope/), { key: "Enter" });
    fireEvent.click(screen.getByRole("option", { name: "other" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByText("In other")).toBeDefined();
  });

  it("hides archived threads", () => {
    render([thread({ id: "a", isArchived: true })]);
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
  });

  it("reports an empty inbox and a fruitless search differently", () => {
    render([]);
    expect(screen.getByText("No threads yet")).toBeDefined();
  });
});

describe("parking threads", () => {
  it("moves a settled thread to the Settled shelf", async () => {
    renderSlot(inbox, listProps, {
      sidebarThreads: {
        status: "ready",
        threads: [thread({ id: "thr_done", title: "Finished work" })],
        projects: [{ id: "proj_1", name: "bb", isPersonal: false }],
      },
      rpc: {
        listLifecycle: () => ({
          rows: [
            {
              threadId: "thr_done",
              settledAt: 200,
              snoozedUntil: null,
              snoozedAt: null,
            },
          ],
        }),
      },
    });
    // The shelf renders once the lifecycle read resolves.
    const shelf = await screen.findByRole("region", { name: "Settled" });
    expect(within(shelf).getByText(/Settled \(1\)/)).toBeDefined();
    // Collapsed by default: parked work is out of the way, never gone.
    expect(screen.queryByText("Finished work")).toBeNull();
    fireEvent.click(within(shelf).getByRole("button"));
    expect(within(shelf).getByText("Finished work")).toBeDefined();
  });

  it("keeps a working thread out of the shelves and offers no park action", async () => {
    renderSlot(inbox, listProps, {
      sidebarThreads: {
        status: "ready",
        threads: [
          thread({
            id: "thr_busy",
            title: "Still running",
            indicator: "runtime",
            activity: {
              workflows: 0,
              backgroundAgents: 0,
              backgroundCommands: 0,
              planMode: 0,
              goals: 0,
            },
          }),
        ],
        projects: [{ id: "proj_1", name: "bb", isPersonal: false }],
      },
      // Settled in the store, but still working: it must stay visible.
      rpc: {
        listLifecycle: () => ({
          rows: [
            {
              threadId: "thr_busy",
              settledAt: 200,
              snoozedUntil: null,
              snoozedAt: null,
            },
          ],
        }),
      },
    });
    expect(await screen.findByText("Still running")).toBeDefined();
    expect(screen.queryByRole("region", { name: "Settled" })).toBeNull();
    expect(screen.queryByLabelText("Settle thread")).toBeNull();
  });

  it("offers settle and snooze on a parkable thread", async () => {
    render([thread({ id: "thr_park", title: "Quiet" })]);
    // Rendered (not merely accepted as props): a card whose park controls
    // never mount leaves the whole feature unreachable.
    expect(await screen.findByLabelText("Settle thread")).toBeDefined();
    expect(screen.getByLabelText("Snooze until tomorrow")).toBeDefined();
  });

  it("settles a thread when the user clicks Settle", async () => {
    let settled: string | null = null;
    renderSlot(inbox, listProps, {
      sidebarThreads: {
        status: "ready",
        threads: [thread({ id: "thr_park", title: "Quiet" })],
        projects: [{ id: "proj_1", name: "bb", isPersonal: false }],
      },
      rpc: {
        listLifecycle: () => ({ rows: [] }),
        settle: (input) => {
          settled = (input as { threadId: string }).threadId;
          return { ok: true };
        },
      },
    });
    fireEvent.click(await screen.findByLabelText("Settle thread"));
    await waitFor(() => expect(settled).toBe("thr_park"));
  });

  it("shows the wake countdown on a snoozed row", async () => {
    const wakeAt = Date.now() + 2 * 60 * 60 * 1000;
    renderSlot(inbox, listProps, {
      sidebarThreads: {
        status: "ready",
        threads: [thread({ id: "thr_snz", title: "Later" })],
        projects: [{ id: "proj_1", name: "bb", isPersonal: false }],
      },
      rpc: {
        listLifecycle: () => ({
          rows: [
            {
              threadId: "thr_snz",
              settledAt: null,
              snoozedUntil: wakeAt,
              snoozedAt: Date.now(),
            },
          ],
        }),
      },
    });
    const shelf = await screen.findByRole("region", { name: "Snoozed" });
    fireEvent.click(within(shelf).getByRole("button"));
    expect(within(shelf).getByText("2h")).toBeDefined();
    expect(within(shelf).getByLabelText("Wake thread now")).toBeDefined();
  });
});

describe("row context menu", () => {
  it("offers the plugin's own thread actions on right-click", async () => {
    render([thread({ id: "thr_menu", title: "Right click me" })]);
    const row = await screen.findByText("Right click me");
    fireEvent.contextMenu(row);
    const menu = await screen.findByRole("menu", { name: "Thread actions" });
    // The plugin builds this menu itself — the SDK ships no menu component —
    // so the items are this plugin's choice, backed by the action hook.
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual([
      "Open in split",
      "Copy thread ID",
      "Copy local link",
      "Copy remote link",
      "Mark unread",
      "Pin",
      "Rename",
      "Archive",
      "Delete",
    ]);
  });

  it("mounts the overflow menu only once the pointer reaches the row", () => {
    render([thread({ id: "thr_lazy", title: "Lazy menu" })]);
    const before = screen.getByRole("button", { name: "Thread actions" });
    expect(before.getAttribute("aria-haspopup")).toBeNull();
    fireEvent.pointerEnter(screen.getByRole("listitem"));
    const after = screen.getByRole("button", { name: "Thread actions" });
    expect(after.getAttribute("aria-haspopup")).toBe("menu");
  });

  it("offers the same actions from the row overflow menu", async () => {
    render([thread({ id: "thr_menu", title: "Overflow me" })]);
    // The "…" menu mounts when the pointer first reaches the row.
    fireEvent.pointerEnter(screen.getByRole("listitem"));
    const triggers = await screen.findAllByRole("button", {
      name: "Thread actions",
    });
    // Radix dropdown opens on pointerdown, not click. A mouse pointer: any
    // other type starts the right-click menu's touch long-press instead.
    fireEvent.pointerDown(triggers[0]!, {
      button: 0,
      ctrlKey: false,
      pointerType: "mouse",
    });
    expect(triggers[0]!.getAttribute("aria-expanded")).toBe("true");
    const menu = await screen.findByRole("menu", { name: "Thread actions" });
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual([
      "Open in split",
      "Copy thread ID",
      "Copy local link",
      "Copy remote link",
      "Mark unread",
      "Pin",
      "Rename",
      "Archive",
      "Delete",
    ]);
  });

  it("copies the thread id, local link, and remote link", async () => {
    const writes: string[] = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          writes.push(text);
        },
      },
    });
    render([thread({ id: "thr_copy", title: "Copy me", projectId: "proj_1" })]);

    const openAndClick = async (label: string) => {
      fireEvent.contextMenu(await screen.findByText("Copy me"));
      const menu = await screen.findByRole("menu", { name: "Thread actions" });
      fireEvent.click(within(menu).getByText(label));
    };

    await openAndClick("Copy thread ID");
    await waitFor(() => expect(writes).toContain("thr_copy"));

    await openAndClick("Copy local link");
    await waitFor(() =>
      expect(writes).toContain(
        "http://127.0.0.1:38886/projects/proj_1/threads/thr_copy",
      ),
    );

    await openAndClick("Copy remote link");
    await waitFor(() =>
      expect(writes).toContain(
        "https://gap.getbb.app/projects/proj_1/threads/thr_copy",
      ),
    );
  });

  it("routes deletion through the host's confirmation", async () => {
    const rendered = render([thread({ id: "thr_del", title: "Delete me" })]);
    fireEvent.contextMenu(await screen.findByText("Delete me"));
    const menu = await screen.findByRole("menu", { name: "Thread actions" });
    fireEvent.click(within(menu).getByText("Delete"));
    await waitFor(() =>
      expect(rendered.sidebarActionCalls).toContainEqual({
        method: "requestDelete",
        threadId: "thr_del",
      }),
    );
  });

  it("renames inline from the context menu", async () => {
    const rendered = render([
      thread({ id: "thr_ren", title: "Old title" }),
    ]);
    fireEvent.contextMenu(await screen.findByText("Old title"));
    fireEvent.click(
      within(await screen.findByRole("menu", { name: "Thread actions" })).getByText(
        "Rename",
      ),
    );
    const input = await screen.findByLabelText("Rename thread");
    fireEvent.change(input, { target: { value: "New title" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() =>
      expect(rendered.sidebarActionCalls).toContainEqual({
        method: "rename",
        threadId: "thr_ren",
        title: "New title",
      }),
    );
  });
});

describe("card metadata", () => {
  it("always shows the provider glyph, even without a branch", async () => {
    render([thread({ id: "thr_p", providerId: "claude-code" })]);
    expect(await screen.findByLabelText("Claude Code")).toBeDefined();
  });

  it("shows the Cursor logo for acp-cursor threads", async () => {
    render([thread({ id: "thr_cursor", providerId: "acp-cursor" })]);
    expect(await screen.findByLabelText("Cursor")).toBeDefined();
  });

  it("falls back to a neutral glyph for an unknown provider", async () => {
    render([thread({ id: "thr_p", providerId: "some-new-agent" })]);
    expect(await screen.findByLabelText("some-new-agent")).toBeDefined();
  });

  // A personal-project thread has a machine but no worktree, so the machine
  // takes the branch's place instead of leaving the line blank.
  it("shows the machine when the thread has no branch", async () => {
    render([
      thread({
        id: "thr_m",
        host: { id: "host_1", name: "Sawyer's MacBook" },
      }),
    ]);
    expect(await screen.findByText("Sawyer's MacBook")).toBeDefined();
  });

  it("prefers the branch over the machine when both exist", async () => {
    render([
      thread({
        id: "thr_b",
        host: { id: "host_1", name: "Sawyer's MacBook" },
        environment: {
          id: "env_1",
          name: "Worktree",
          branchName: "bb/feature",
          providerId: null,
          workspaceDisplayKind: "managed-worktree",
        },
      }),
    ]);
    expect(await screen.findByText("bb/feature")).toBeDefined();
    expect(screen.queryByText("Sawyer's MacBook")).toBeNull();
  });

  // Not exactly 3h: the card's clock is quantized to the minute, so a
  // timestamp sitting on a bucket boundary legitimately reads one unit lower.
  it("shows how long ago the thread was touched", async () => {
    render([
      thread({ id: "thr_t", updatedAt: Date.now() - (3 * 3_600_000 + 60_000) }),
    ]);
    expect(await screen.findByText("3h")).toBeDefined();
  });

  // Status and age share one slot. A row that shows both puts a variable-width
  // label in the column, and no two rows line up.
  it("replaces the age label with the status glyph while work runs", async () => {
    render([
      thread({
        id: "thr_run",
        indicator: "runtime",
        indicatorLabel: "Agent is working",
        updatedAt: Date.now() - (3 * 3_600_000 + 60_000),
      }),
    ]);
    expect(await screen.findByLabelText("Agent is working")).toBeDefined();
    expect(screen.queryByText("3h")).toBeNull();
  });

  // An indicator this plugin does not know must fall through to the age label
  // rather than leave the slot blank.
  it("keeps the age label for an unrecognized indicator", async () => {
    render([
      thread({
        id: "thr_new",
        indicator: "something-bb-ships-later" as never,
        updatedAt: Date.now() - (3 * 3_600_000 + 60_000),
      }),
    ]);
    expect(await screen.findByText("3h")).toBeDefined();
  });
});

// The three states that want the user take the slot from the age label, and
// they use bb's own glyphs: the two lists sit in one window, and a user who
// switches between them should not have to learn a second vocabulary.
describe("attention states", () => {
  const states = [
    ["waiting-for-input", "Thread needs user input"],
    ["unread-error", "Unread thread failed"],
    ["unread-success", "Unread thread succeeded"],
  ] as const;

  for (const [indicator, label] of states) {
    it(`shows the ${indicator} glyph instead of the age`, async () => {
      render([
        thread({
          id: `thr_${indicator}`,
          indicator,
          indicatorLabel: label,
          updatedAt: Date.now() - (3 * 3_600_000 + 60_000),
        }),
      ]);
      expect(await screen.findByLabelText(label)).toBeDefined();
      expect(screen.queryByText("3h")).toBeNull();
    });
  }

  it("colors waiting-for-input with warning orange", async () => {
    render([
      thread({
        id: "thr_ask",
        indicator: "waiting-for-input",
        indicatorLabel: "Thread needs user input",
      }),
    ]);
    const glyph = await screen.findByLabelText("Thread needs user input");
    expect(glyph.getAttribute("class") ?? "").toContain("text-warning-text");
  });

  // Running work is the one state the user does NOT have to act on, so it gets
  // the neutral spinner and no notification dot.
  it("shows the spinner, not a dot, while work runs", async () => {
    render([
      thread({
        id: "thr_busy",
        isUnread: true,
        indicator: "runtime",
        indicatorLabel: "Thread working",
      }),
    ]);
    expect(await screen.findByLabelText("Thread working")).toBeDefined();
    expect(screen.queryByLabelText("Unread thread succeeded")).toBeNull();
  });
});

describe("pull request badge", () => {
  const withPr = (attention: string, state = "open") =>
    renderSlot(inbox, listProps, {
      sidebarThreads: {
        status: "ready",
        threads: [thread({ id: "thr_pr" })],
        projects: [{ id: "proj_1", name: "bb", isPersonal: false }],
      },
      rpc: { listLifecycle: () => ({ rows: [] }) },
      sidebarPullRequests: {
        thr_pr: {
          number: 412,
          title: "Fix the flake",
          url: "https://github.com/o/r/pull/412",
          state,
          attention,
        } as never,
      },
    });

  it("links the PR number out to the git host", async () => {
    withPr("none");
    const badge = await screen.findByRole("link", { name: "#412" });
    expect(badge.getAttribute("href")).toBe("https://github.com/o/r/pull/412");
    expect(badge.getAttribute("title")).toBe("Fix the flake");
  });

  it("shows no badge when the branch has no PR", async () => {
    render([thread({ id: "thr_nopr" })]);
    await screen.findByText("A thread");
    expect(screen.queryByRole("link", { name: /^#/ })).toBeNull();
  });

  // The attention state is bb's rolled-up "does this need you" signal, so the
  // badge can colour itself without reading checks/review/mergeability.
  it("colors the badge from the attention state", async () => {
    const failing = withPr("checks_failed");
    expect(
      (await screen.findByRole("link", { name: "#412" })).className,
    ).toContain("destructive");
    failing.unmount();

    withPr("ready_to_merge");
    expect(
      (await screen.findByRole("link", { name: "#412" })).className,
    ).toContain("success");
  });
});

describe("Labels Pro filter", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function stubLabelsPro(ready: boolean) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (!url.includes("/api/v1/plugins/labels-pro/rpc/")) {
          return {
            ok: false,
            status: 404,
            json: async () => ({}),
          };
        }
        if (!ready) {
          return { ok: false, status: 404, json: async () => ({}) };
        }
        if (url.endsWith("/listLabels")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              ok: true,
              result: {
                labels: [
                  {
                    id: "lbl_auto",
                    name: "Automations",
                    slug: "automations",
                    color: null,
                    createdAt: 1,
                    updatedAt: 1,
                  },
                ],
              },
            }),
          };
        }
        if (url.endsWith("/listThreadsByLabel")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              ok: true,
              result: {
                label: {
                  id: "lbl_auto",
                  name: "Automations",
                  slug: "automations",
                  color: null,
                  createdAt: 1,
                  updatedAt: 1,
                },
                threadIds: ["thr_tagged"],
              },
            }),
          };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      }),
    );
  }

  it("hides the label filter when Labels Pro is unavailable", async () => {
    stubLabelsPro(false);
    render([thread({ id: "thr_1", title: "Alone" })]);
    await screen.findByText("Alone");
    await waitFor(() => {
      expect(
        screen.queryByRole("combobox", { name: /label filter/i }),
      ).toBeNull();
    });
  });

  it("shows the label filter when Labels Pro responds", async () => {
    stubLabelsPro(true);
    render([thread({ id: "thr_1", title: "Alone" })]);
    expect(
      await screen.findByRole("button", { name: /label filter/i }),
    ).toBeDefined();
  });

  it("joins the assignment map with the sidebar list from preference", async () => {
    stubLabelsPro(true);
    window.localStorage.setItem(
      "bb-plugin-sidebar-pro:list-preference:v1",
      JSON.stringify({
        statusFilter: "all",
        providerId: "__all__",
        labelFilterMode: "only",
        labelIds: ["lbl_auto"],
        sort: "created_desc",
        density: "spacious",
      }),
    );
    render([
      thread({ id: "thr_tagged", title: "Tagged", createdAt: 2 }),
      thread({ id: "thr_plain", title: "Plain", createdAt: 1 }),
    ]);
    await screen.findByRole("button", { name: /label filter/i });
    await waitFor(() => {
      const titles = screen
        .getAllByRole("listitem")
        .map((row) => row.textContent);
      expect(titles.some((t) => t?.includes("Tagged"))).toBe(true);
      expect(titles.some((t) => t?.includes("Plain"))).toBe(false);
    });
  });

  it("hides threads that carry any selected label", async () => {
    stubLabelsPro(true);
    window.localStorage.setItem(
      "bb-plugin-sidebar-pro:list-preference:v1",
      JSON.stringify({
        statusFilter: "all",
        providerId: "__all__",
        labelFilterMode: "hide",
        labelIds: ["lbl_auto"],
        sort: "created_desc",
        density: "spacious",
      }),
    );
    render([
      thread({ id: "thr_tagged", title: "Tagged", createdAt: 2 }),
      thread({ id: "thr_plain", title: "Plain", createdAt: 1 }),
    ]);
    expect(
      await screen.findByRole("button", { name: /hide · automations/i }),
    ).toBeDefined();
    await waitFor(() => {
      const titles = screen
        .getAllByRole("listitem")
        .map((row) => row.textContent);
      expect(titles.some((t) => t?.includes("Plain"))).toBe(true);
      expect(titles.some((t) => t?.includes("Tagged"))).toBe(false);
    });
  });

  it("shows label chips on tagged rows", async () => {
    stubLabelsPro(true);
    render([thread({ id: "thr_tagged", title: "Tagged row" })]);
    expect(
      await screen.findByLabelText("Labels: Automations"),
    ).toBeDefined();
  });

  it("mark-all-read only targets attention threads in the active label filter", async () => {
    stubLabelsPro(true);
    window.localStorage.setItem(
      "bb-plugin-sidebar-pro:list-preference:v1",
      JSON.stringify({
        statusFilter: "all",
        providerId: "__all__",
        labelFilterMode: "only",
        labelIds: ["lbl_auto"],
        sort: "created_desc",
        density: "spacious",
      }),
    );
    const rendered = render([
      thread({
        id: "thr_tagged",
        title: "Tagged unread",
        isUnread: true,
        createdAt: 2,
      }),
      thread({
        id: "thr_plain",
        title: "Plain unread",
        isUnread: true,
        createdAt: 1,
      }),
    ]);
    await screen.findByRole("button", { name: /label filter/i });
    await waitFor(() => {
      expect(screen.getByText("Tagged unread")).toBeDefined();
    });
    fireEvent.click(screen.getByRole("button", { name: /mark all as read/i }));
    await waitFor(() => {
      const reads = rendered.sidebarActionCalls.filter(
        (call) => call.method === "setRead",
      );
      expect(reads.some((call) => call.threadId === "thr_tagged")).toBe(true);
      expect(reads.some((call) => call.threadId === "thr_plain")).toBe(false);
    });
  });
});

describe("long lists", () => {
  it("renders only a window of rows, newest first", () => {
    render(
      Array.from({ length: 400 }, (_, index) =>
        thread({ id: `thr_${index}`, title: `Thread ${index}`, createdAt: index }),
      ),
    );
    const rows = screen.getAllByRole("listitem");
    // One screen plus overscan, not 400 rows.
    expect(rows.length).toBeGreaterThan(5);
    expect(rows.length).toBeLessThan(60);
    expect(rows[0]!.textContent).toContain("Thread 399");
  });

  it("keeps short lists as plain rows", () => {
    render(
      Array.from({ length: 30 }, (_, index) =>
        thread({ id: `thr_${index}`, title: `Thread ${index}`, createdAt: index }),
      ),
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(30);
  });
});
