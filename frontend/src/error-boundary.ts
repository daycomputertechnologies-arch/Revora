window.addEventListener('unhandledrejection', function(event) {
  if (event.reason && event.reason.message && event.reason.message.includes('fetchProtocolParameters')) {
    console.warn('Caught protocol parameter fetch warning:', event.reason);
  }
});
