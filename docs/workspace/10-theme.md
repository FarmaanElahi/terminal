# Theme

## Theme set

The engine supports exactly:

```ts
type ThemeName = "dark" | "light";
```

`high-contrast` and `colorblind` are removed from the engine's public theme set and theme table.

## Default

- Workspace default: `dark`.
- The theme is explicit in workspace construction options but not stored in workspace state.
- Switching workspaces does not change the theme.

## Workspace API

```ts
ws.setTheme("dark" | "light"): void;
ws.getTheme(): "dark" | "light";
```

`setTheme()` updates:

- every mounted chart;
- the shared header;
- dock chrome;
- workspace picker;
- palettes and dialogs;
- all workspace surfaces.

It emits `theme:changed`.

## Host ownership

The host owns the selected theme and its persistence.

```ts
const savedTheme = await hostStorage.get("app.theme");
const ws = new AtlasWorkspace(host, {
  theme: savedTheme === "light" ? "light" : "dark",
  storage: atlasStorage,
});

ws.on("theme:changed", ({ theme }) => {
  void hostStorage.set("app.theme", theme);
});
```

The host places the theme control in its own chrome. The workspace header has no theme control.

## Tokens

- Workspace DOM chrome is styled through semantic `--atlas-*` custom properties.
- Canvas colors come from the chart theme resolved for `dark` or `light`.
- DOM and canvas tokens must resolve from one semantic palette so charts and chrome stay visually aligned.
- Hosts may override token values with CSS on the workspace container, but the named theme remains `dark` or `light`.
- Custom named themes are not supported.

## Persistence

Theme is never written into the workspace document. Persisting it in AtlasStorage under a host-chosen key is allowed and recommended.

## Migration

No migration of `meridian:theme` or any prior theme preference. The host starts from its own stored value or dark.

## Acceptance

- No code path can request a theme outside `dark`/`light`.
- Theme changes propagate to all mounted charts and all chrome.
- Theme is absent from `getState()`.
- The workspace picker and docks follow theme changes live.
- Header has no theme control.
- Reload restores the host-chosen theme through the host's storage.
