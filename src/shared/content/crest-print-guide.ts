import { WEDDING_PACK_PRICING } from '@/shared/wedding/pricing';

export const crestPrintGuide = {
  title: 'Using the wedding crest generator for printed invitations',
  intro:
    'Start with the smallest place you want to use your crest. A design that reads clearly on a folded menu usually has room to grow on a welcome board. The reverse can be a surprise.',
  app: {
    name: 'Wedding Crest Generator',
    path: '/create',
    price: WEDDING_PACK_PRICING.amount / 100,
  },
  items: [
    [
      'What should I bring to the wedding crest generator?',
      'Write down both names exactly as you want guests to see them. Include accents, spaces and punctuation. Decide whether the date belongs inside the illustration or in the invitation text below it. Keeping it outside makes the same artwork easier to use for thank you notes.',
      'Pick one reference for color and one for subject matter. For example, use a swatch of the bridesmaid fabric for the blue and a photograph of the ceremony gate for its shape. You can describe the gate without asking the illustration to reproduce every stone.',
      'If you already have a paper sample, sit it beside the screen. An ivory border may disappear against cream stock even when it looks distinct on a white display.',
    ],
    [
      'Should I start with an example or choose my own style?',
      'Start with an example when you can point to the part you like. It might be the way two branches almost meet over the initials, or how much space sits between a shield and the names. Keep that feature in mind as you choose your own details.',
      'Start with the style options when you already have a clear brief. Botanical watercolor suits loose petals and uneven washes. Minimal line art gives a distinctive silhouette more room. Vintage engraving adds texture, which is worth testing at the actual size of your invitation.',
      'An example is a starting point. Your names may take up a different amount of space, and generating a new illustration can change the composition.',
    ],
    [
      'How do I fit two names of very different lengths?',
      'Try reading the names as shapes. A short name like Jo next to Alexandra leaves a lot of empty space on one side of a centered drawing. A stacked arrangement can give each name its own center line. Initials are another option when the frame is narrow.',
      'For an invitation with a generous heading, let the printed text carry both full names and use the initials inside the crest. Guests can still tell whose wedding it is, and a long surname will not compete with the flowers around it.',
      'When you check a result, cover the invitation text. Can someone else read both initials without a hint? Look closely where the loops cross and where a capital might blend into a stem.',
    ],
    [
      'How can I include the venue without printing its name twice?',
      'Choose scene inspiration if the location should influence the illustration. A hillside, a row of cypress trees or the curve of a harbor can suggest the place while the invitation supplies the full address. Choose the printed location option when you want those words in the artwork.',
      'For a city wedding, a single architectural detail often tells more of the story than a whole skyline. Think of the green door you will walk through or the ironwork above it. Pair that feature with a quiet border so the outline stays visible.',
      'Keep arrival instructions and room numbers in the surrounding stationery. You can then correct a last minute change without generating another crest.',
    ],
    [
      'Which flowers and personal touches work well together?',
      'Give each detail a job. A long olive branch can define the outside of a frame. A round peony can anchor the bottom. A small dog portrait needs open space around the ears and face, so it may work best where a large flower would otherwise sit.',
      'If both partners want to include a family flower, try one on either side. Let the leaves share a color so the arrangement feels related even if the blooms have very different shapes.',
      'For a reference photo, choose a clear view of the subject against a simple background. A close view of your dog sitting upright gives a more useful silhouette than a group photograph taken across the garden.',
    ],
    [
      'How do I match colors to stationery I already have?',
      'Choose the darkest color first. Use the invitation ink or a deep shade from the envelope lining as a reference. Then pick a supporting color for the larger illustrated areas and reserve the brightest accent for something small, such as berries or a ribbon.',
      'If your stationer supplied a hex value, enter it with the custom color control. Treat it as a starting point for the illustration. A watercolor wash will include lighter and darker areas, and the printed result depends on the paper and ink.',
      'Print a small proof next to the invitation rather than comparing two screens. Look at the pair in daylight and again under the lighting you expect at dinner.',
    ],
    [
      'Which details can I check before I pay?',
      'You can explore examples and prepare your choices before purchasing. At Review, compare the spelling, date, style and colors with your invitation draft. If you started from an example, check which of its details you actually want to keep.',
      'The example is not a finished portrait of your wedding. AI generation starts after payment. The Wedding Image Pack includes a week of regenerations, so plan time to look at proofs together while you can still try changes.',
      'If your printer needs a specific file type or a minimum image size, ask about those requirements before ordering. A request for editable vector paths is different from a request for a high resolution image.',
    ],
    [
      'What should I change first if the design looks crowded?',
      'Save the version you like best, then change one thing at a time. Remove a secondary motif before changing the lettering. If the names become easier to read, the extra decoration was taking space away from the center.',
      'If the center still feels tight, try a simpler border or switch from full names to initials. Compare both results at the width you intend to print. A tiny gap between a branch and a letter can close up when the image is reduced.',
      'AI renders the lettering and drawing together. A new version can change details you did not ask to alter, so check spelling and dates again before choosing your final file.',
    ],
    [
      'How do I know whether the file will print sharply?',
      'Use the dimensions of the downloaded original, not a screenshot of the preview. Divide the pixel width by the width in inches you plan to print. An image that is 1,200 pixels wide gives 300 pixels per inch at four inches and 150 at eight.',
      'Ask the printer which resolution suits the material and viewing distance. A menu held in the hand and a welcome board viewed across a hallway have different demands. Enlarging the file in a layout program does not add detail to the original.',
      'Print one invitation at actual size. Check the smallest date characters, the thinnest strokes and the pale edges of the flowers. Keep the approved file and the proof together so every supplier works from the same version.',
    ],
    [
      'Can I use the same artwork for a wax seal or embroidery?',
      'Show the supplier your smallest intended impression before ordering a batch. A painted gradient can look beautiful on paper but gives a stamp maker no clear boundary to cut. Fine gaps can also fill with wax or close when stitched.',
      'Consider a companion monogram for those pieces. Keep the same initials and general shape as the printed crest, then leave the flowers and shading for the invitation. Ask for a photograph of one physical sample before committing to the full quantity.',
    ],
  ],
} as const;
