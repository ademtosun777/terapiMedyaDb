/** Browser tab title. React moves <title> into <head>; render only one per page. */
export const PageTitle = ({ children }: { children: string }) => <title>{`${children} · Terapi Medya`}</title>
