# Animated image playback

Open **Settings → Appearance → Automatically play animated images** to
control raster image animation in all desktop workspaces. The default is on.
The preference is saved across app restarts. Turning it on allows normal
workspace behavior, including the workspace's own GIF preference.

![Animated image playback preference](images/animated-image-playback.png)

When off, supported images stay visible without animation. GIF, APNG and
animated WebP were verified in testing, including an
extensionless avatar URL. The policy operates on decoded images, so it does
not depend on a URL ending in `.gif`. Videos, CSS animations and SVG
animations are outside this control's tested scope.

Reload each workspace after changing the preference to update images that
were already loaded. No application restart is required. This follows
[Electron's image policy limitation](https://www.electronjs.org/docs/latest/api/web-contents#contentssetimageanimationpolicypolicy).
The app sets the initial policy before a workspace loads, and follows
preference changes for subsequently loaded images. It does not automatically
reload a workspace or rewrite images in the web client's DOM.

Only when playback is off, right-click an HTTP(S) image and choose
**View image animation** to play it in a separate window. Desktop sends
workspace credentials only for HTTPS images on the workspace origin and
blocks redirects for those requests. Other images must be publicly accessible.
Preview requests omit the workspace referrer. Signing out or removing the
workspace closes its viewers. Closing a viewer leaves the workspace's
animation preference unchanged. For data/blob images, enable playback and reload the workspace instead.

## Existing preferences

The web client's [Autoplay GIFs](https://docs.rocket.chat/docs/accessibility-and-appearance)
setting is useful for its interactive GIF controls. The desktop setting adds
a browser image policy across all workspaces and the verified raster image
formats, including avatars. A desktop policy can also stop a GIF that the
workspace would otherwise play on interaction; use the separate viewer in
that case.

[Auto Load Images and Collapse Embedded Media](https://docs.rocket.chat/accounts)
change loading or visibility. They do not provide this combination of visible
still images and a desktop-wide animation policy. CSS reduced-motion media
queries are not a substitute for controlling raster image decoding. This
preference is explicit and preserves the existing default regardless of OS
motion settings.
