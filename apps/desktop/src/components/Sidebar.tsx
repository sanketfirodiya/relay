import { useMemo, useState } from "react";
import { useStore } from "../lib/store";
import { history } from "../lib/local";
import { atLeast, type Item } from "../lib/types";
import { MethodBadge, timeAgo } from "./ui";
import { confirmAction, promptText } from "./dialogs";
import { Icon } from "./Icon";

export function Sidebar({ onImport }: { onImport(): void }) {
  const [tab, setTab] = useState<"collections" | "history">("collections");
  const role = useStore((s) => s.role);
  const collectionCount = useStore((s) => s.collections.length);
  return (
    <aside className="sidebar" aria-label="Request navigation">
      <div className="seg sidebar-tabs">
        <button className={tab === "collections" ? "on" : ""} aria-pressed={tab === "collections"} onClick={() => setTab("collections")}><Icon name="collection" size={15} />Collections<span className="nav-count">{collectionCount}</span></button>
        <button className={tab === "history" ? "on" : ""} aria-pressed={tab === "history"} onClick={() => setTab("history")}><Icon name="clock" size={15} />History</button>
      </div>
      {tab === "collections" ? <Collections /> : <History />}
      {atLeast(role, "editor") && <div className="sidebar-footer"><button className="ghost" onClick={onImport}><Icon name="upload" size={15} />Import from Postman</button></div>}
    </aside>
  );
}

function Collections() {
  const collections = useStore((s) => s.collections);
  const items = useStore((s) => s.items);
  const role = useStore((s) => s.role);
  const presence = useStore((s) => s.presence);
  const me = useStore((s) => s.me);
  const { createCollection } = useStore.getState();
  const [filter, setFilter] = useState("");
  const canEdit = atLeast(role, "editor");

  const byParent = useMemo(() => {
    const m = new Map<string, Item[]>();
    for (const it of Object.values(items)) {
      const k = it.parent_id ?? `c:${it.collection_id}`;
      (m.get(k) ?? m.set(k, []).get(k)!).push(it);
    }
    for (const list of m.values())
      list.sort((a, b) => (a.kind === b.kind ? a.sort_order - b.sort_order || a.name.localeCompare(b.name) : a.kind === "folder" ? -1 : 1));
    return m;
  }, [items]);

  const viewers = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const p of presence) if (p.item_id && p.user_id !== me?.id) (m.get(p.item_id) ?? m.set(p.item_id, []).get(p.item_id)!).push(p.email);
    return m;
  }, [presence, me]);

  const q = filter.trim().toLowerCase();
  const matches = (it: Item): boolean =>
    !q || it.name.toLowerCase().includes(q) || it.url.toLowerCase().includes(q) || (byParent.get(it.id) ?? []).some(matches);

  const addCollection = async () => {
    const name = await promptText("New collection");
    if (name?.trim()) await createCollection(name.trim());
  };

  return (
    <div className="tree">
      <div className="tree-tools">
        <div className="search-field"><Icon name="search" size={14} /><input aria-label="Filter requests" placeholder="Find a request…" value={filter} onChange={(e) => setFilter(e.target.value)} /></div>
        {canEdit && <button className="ghost icon-button" title="New collection" aria-label="New collection" onClick={addCollection}><Icon name="plus" /></button>}
      </div>
      {collections.length === 0 && (
        <div className="empty">
          <Icon name="collection" size={26} />
          <strong>No collections yet</strong>
          <p>Group related requests into a collection.</p>
          {canEdit && <button className="link" onClick={addCollection}><Icon name="plus" size={14} />Create a collection</button>}
        </div>
      )}
      {collections.map((c) => {
        const collectionMatches = !!q && c.name.toLowerCase().includes(q);
        const children = byParent.get(`c:${c.id}`) ?? [];
        const filtered = collectionMatches ? children : children.filter(matches);
        if (q && !collectionMatches && !filtered.length) return null;
        return <CollectionNode key={c.id} id={c.id} name={c.name} children={filtered} byParent={byParent} matches={collectionMatches ? () => true : matches} canEdit={canEdit} viewers={viewers} forceOpen={!!q} />;
      })}
      {!!q && collections.length > 0 && !collections.some((c) => c.name.toLowerCase().includes(q) || (byParent.get(`c:${c.id}`) ?? []).some(matches)) && <div className="empty"><Icon name="search" size={24} /><strong>No matching requests</strong><p>Try another name or URL.</p></div>}
    </div>
  );
}

interface NodeProps {
  byParent: Map<string, Item[]>;
  matches(it: Item): boolean;
  canEdit: boolean;
  viewers: Map<string, string[]>;
  forceOpen: boolean;
}

function CollectionNode({ id, name, children, ...rest }: NodeProps & { id: string; name: string; children: Item[] }) {
  const [open, setOpen] = useState(true);
  const { createItem, renameCollection, deleteCollection } = useStore.getState();
  return (
    <div className="node">
      <div className="row collection" role="button" tabIndex={0} aria-expanded={open || rest.forceOpen} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); setOpen(!open); } }} onClick={() => setOpen(!open)}>
        <span className="caret"><Icon name={open || rest.forceOpen ? "chevron-down" : "chevron-right"} size={12} /></span>
        <Icon name="collection" size={15} />
        <span className="label">{name}</span>
        {rest.canEdit && (
          <span className="row-actions" onClick={(e) => e.stopPropagation()}>
            <button title="New request" aria-label={`New request in ${name}`} onClick={() => createItem(id, "request")}><Icon name="plus" size={13} /></button>
            <button title="New folder" aria-label={`New folder in ${name}`} onClick={() => createItem(id, "folder")}><Icon name="folder-plus" size={13} /></button>
            <button title="Rename" aria-label={`Rename ${name}`} onClick={async () => { const n = await promptText("Rename collection", name); if (n) void renameCollection(id, n); }}><Icon name="edit" size={13} /></button>
            <button title="Delete" aria-label={`Delete ${name}`} onClick={async () => (await confirmAction("Delete collection", `Delete "${name}" and everything in it for the whole team?`)) && deleteCollection(id)}><Icon name="trash" size={13} /></button>
          </span>
        )}
      </div>
      {(open || rest.forceOpen) && <div className="children">{children.map((it) => <ItemNode key={it.id} item={it} {...rest} />)}</div>}
    </div>
  );
}

function ItemNode({ item, byParent, matches, canEdit, viewers, forceOpen }: NodeProps & { item: Item }) {
  const [open, setOpen] = useState(true);
  const activeId = useStore((s) => s.activeItemId);
  const dirty = useStore((s) => s.drafts[item.id]?.dirty);
  const { openItem, createItem, renameItem, deleteItem } = useStore.getState();
  const watchers = viewers.get(item.id);

  if (item.kind === "folder") {
    const kids = (byParent.get(item.id) ?? []).filter(matches);
    return (
      <div className="node">
        <div className="row folder" role="button" tabIndex={0} aria-expanded={open || forceOpen} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); setOpen(!open); } }} onClick={() => setOpen(!open)}>
          <span className="caret"><Icon name={open || forceOpen ? "chevron-down" : "chevron-right"} size={12} /></span>
          <Icon name="folder" size={14} />
          <span className="label">{item.name}</span>
          {canEdit && (
            <span className="row-actions" onClick={(e) => e.stopPropagation()}>
              <button title="New request" aria-label={`New request in ${item.name}`} onClick={() => createItem(item.collection_id, "request", item.id)}><Icon name="plus" size={13} /></button>
              <button title="Rename" aria-label={`Rename ${item.name}`} onClick={async () => { const n = await promptText("Rename folder", item.name); if (n) void renameItem(item.id, n); }}><Icon name="edit" size={13} /></button>
              <button title="Delete" aria-label={`Delete ${item.name}`} onClick={async () => (await confirmAction("Delete folder", `Delete "${item.name}" and its requests for the whole team?`)) && deleteItem(item.id)}><Icon name="trash" size={13} /></button>
            </span>
          )}
        </div>
        {(open || forceOpen) && <div className="children">{kids.map((k) => <ItemNode key={k.id} item={k} byParent={byParent} matches={matches} canEdit={canEdit} viewers={viewers} forceOpen={forceOpen} />)}</div>}
      </div>
    );
  }
  return (
    <div className={`row request ${activeId === item.id ? "active" : ""}`} role="button" tabIndex={0} aria-current={activeId === item.id ? "page" : undefined} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openItem(item.id); } }} onClick={() => openItem(item.id)}>
      <MethodBadge method={item.method} />
      <span className="label">{item.name}{dirty && <span className="dot" title="Unsaved changes">●</span>}</span>
      {watchers && <span className="watchers" title={`Open by ${watchers.join(", ")}`}><Icon name="users" size={12} />{watchers.length}</span>}
      {canEdit && (
        <span className="row-actions" onClick={(e) => e.stopPropagation()}>
          <button title="Delete" aria-label={`Delete ${item.name}`} onClick={async () => (await confirmAction("Delete request", `Delete "${item.name}" for the whole team?`)) && deleteItem(item.id)}><Icon name="trash" size={13} /></button>
        </span>
      )}
    </div>
  );
}

function History() {
  const workspaceId = useStore((s) => s.workspaceId);
  useStore((s) => s.historyTick);
  const items = useStore((s) => s.items);
  const { openItem } = useStore.getState();
  const [, force] = useState(0);
  const entries = workspaceId ? history.list(workspaceId) : [];
  return (
    <div className="tree">
      <div className="tree-tools">
        <span className="muted small">Only you see your history</span>
        {entries.length > 0 && <button className="link" onClick={() => { history.clear(workspaceId!); force((n) => n + 1); }}>Clear</button>}
      </div>
      {entries.length === 0 && <div className="empty"><Icon name="clock" size={26} /><strong>No requests sent yet</strong><p>Your recent requests will appear here. History stays on this computer.</p></div>}
      {entries.map((h) => (
        <div key={h.id} className="row request" onClick={() => h.item_id && items[h.item_id] && openItem(h.item_id)}>
          <MethodBadge method={h.method} />
          <span className="label" title={h.url}>{h.url.replace(/^https?:\/\//, "")}</span>
          <span className={`status-pill small s${String(h.status ?? 0)[0]}`}>{h.status ?? "ERR"}</span>
          <span className="muted small">{timeAgo(h.at)}</span>
        </div>
      ))}
    </div>
  );
}
