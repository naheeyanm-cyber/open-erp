const { contextBridge, ipcRenderer } = require('electron')

const CHANNELS = ['status', 'setup', 'login', 'consent', 'start', 'stop', 'logout', 'reset', 'openErp']

contextBridge.exposeInMainWorld('agent', {
  call: (channel, arg) => {
    if (!CHANNELS.includes(channel)) throw new Error(`Unknown channel ${channel}`)
    return ipcRenderer.invoke(channel, arg)
  },
})
