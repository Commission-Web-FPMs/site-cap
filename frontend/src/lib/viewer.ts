export type Viewer = { role: string };

let request: Promise<Viewer | null> | undefined;

// Share the in-flight check between the header, route guard and catalogue.
export function viewer() {
  request ??= fetch("/api/me")
    .then(async (response) => {
      if (response.status === 401) return null;
      if (!response.ok) throw new Error("Compte indisponible");
      const data: Viewer = await response.json();
      return data;
    })
    .finally(() => { request = undefined; });
  return request;
}
