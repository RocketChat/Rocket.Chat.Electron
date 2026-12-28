// Links a package's stylesheet once per window, from the node_modules folder next to app/.
export const loadStyle = (packagePath: string) => {
  const href = `../node_modules/${packagePath}`;
  if (document.querySelector(`link[href="${href}"]`)) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  document.head.append(link);
};
