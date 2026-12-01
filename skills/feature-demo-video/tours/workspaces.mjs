// An example tour: the workspace tabs and the Add workspace view. Copy it to start a new tour.
//
//   node skills/feature-demo-video/scripts/record.mjs skills/feature-demo-video/tours/workspaces.mjs --server chat.example.com

/** The tab of a workspace. Its label holds the workspace URL. */
const tab = (host) =>
  `[...document.querySelectorAll('button')].find((b) => visible(b) && (b.getAttribute('aria-label') ?? '').includes(${JSON.stringify(`://${host}`)}))`;

export const scenes = {
  async tabs(t) {
    await t.caption('Each workspace has a tab with its unread state');
    t.move('main', tab(t.opt.server));
    await t.sleep(2500);
  },

  async add(t) {
    await t.caption('Add workspace asks for the address of a workspace');
    t.click('main', t.label('Add workspace'));
    // A scene checks the result of its action, not only the click.
    t.ui(
      `await waitFor(() => [...document.querySelectorAll('form input')].find(visible), 'the address field');`
    );
    await t.sleep(2500);
    await t.caption('A click on a tab goes back to that workspace');
    t.click('main', tab(t.opt.server));
    await t.sleep(2000);
  },
};
