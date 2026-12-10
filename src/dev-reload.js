const loadedRevision = document.querySelector('#zeno-dev-reload').dataset.revision;

async function checkForUpdate() {
  try {
    const response = await fetch('/__zeno-dev/revision', {cache:'no-store'});
    if (response.ok && await response.text() !== loadedRevision &&
        window.dispatchEvent(new Event('zeno:dev-reload', {cancelable:true}))) {
      location.reload();
      return;
    }
  } catch {
    // The local service may be restarting. Check again on the next poll.
  }
  setTimeout(checkForUpdate, 750);
}

setTimeout(checkForUpdate, 750);
