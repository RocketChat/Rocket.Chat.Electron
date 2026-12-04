type WindowsReplyToastOptions = {
  id: string;
  title: string;
  body: string;
  iconPath?: string;
  silent?: boolean;
  actions?: string[];
  replyLabel: string;
};

const xmlEntities: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};

const escapeXml = (value: string): string =>
  value.replace(/[&<>"']/g, (char) => xmlEntities[char]);

// Electron writes a fixed English "Reply" label on the button of a Windows
// toast with an inline reply. This builds the same toast, with the same
// activation arguments, but with a translated label.
export const buildWindowsReplyToastXml = ({
  id,
  title,
  body,
  iconPath,
  silent,
  actions = [],
  replyLabel,
}: WindowsReplyToastOptions): string => {
  const lines =
    title && body ? [title, body] : [title || body || '[no message]'];
  const texts = lines.map((line) => `<text>${escapeXml(line)}</text>`).join('');
  const image = iconPath
    ? `<image id="1" placement="appLogoOverride" hint-crop="none" src="${escapeXml(iconPath)}"/>`
    : '';
  const tag = escapeXml(id);
  const buttons = actions
    .map(
      (text, index) =>
        `<action activationType="foreground" arguments="type=action&amp;action=${index}&amp;tag=${tag}" content="${escapeXml(text)}"/>`
    )
    .join('');
  const audio = silent ? '<audio silent="true"/>' : '';

  return (
    `<toast><visual><binding template="ToastGeneric">${texts}${image}</binding></visual>` +
    `<actions><input id="reply" type="text"/>${buttons}` +
    `<action activationType="foreground" arguments="type=reply&amp;tag=${tag}" content="${escapeXml(replyLabel)}" hint-inputId="reply"/>` +
    `</actions>${audio}</toast>`
  );
};
