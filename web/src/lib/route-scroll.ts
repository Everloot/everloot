let destination: string | undefined;

export function rememberRouteScroll(pathname?: string) {
  destination = pathname;
}

export function revealRouteStart(pathname: string | null) {
  const requested = destination;
  rememberRouteScroll();
  if (pathname !== requested) return;

  // The App Router treats the space under a sticky header as visible. Align the main landmark
  // with the bottom of the header when a new page link would otherwise leave its start covered.
  const header = document.querySelector("body > header");
  const main = document.getElementById("main-content");
  if (header && main && main.getBoundingClientRect().top < header.getBoundingClientRect().bottom) {
    main.scrollIntoView({ block: "start", inline: "nearest" });
  }
}
