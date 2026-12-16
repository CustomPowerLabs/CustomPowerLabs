Let the forces design the part

Version a6f7a85f5d64.

This folder is a static website demonstration. Serve it as it is from any web server (no server code is needed) and open the page that loads the manifest.

  manifest.json        the desktop description of the demonstration, with the numbers shown and where each came from
  manifest-phone.json  the same for a phone: a lighter model of the machine
  machine.glb          the machine's parts (the cranks are separate), one node for each part, named by the part's id
  motion.json          where each part is at each crank angle
  controls.json        the three force coefficients per bar of pressure, at each crank angle, for each crank
  page.json            the page's few settings: the first view, the stress toggle, the largest exaggeration, where the two cranks stand
  crank/               one result package for each crank: the stress and movement per newton of each force, and the saved design steps
  *.pack              data files packed to travel smaller (gzip; the manifests' "packed" says how). Serve them as they are, without a content encoding
  embed.js, chunks/    the viewer

Every number in the manifests is stated with its source. Nothing here is a prediction beyond the stated limits of the model.
