/**
 * @format
 */
import { AppRegistry } from 'react-native'
import './shim'
import './src/utils/animatedStyleGuard'
import './src/utils/listRenderFix'
import './src/app'
import TrackPlayer from 'react-native-track-player'
import { carWithHeadlessTask } from './src/headlessBoot'

TrackPlayer.registerPlaybackService(() => require('./src/plugins/player/service').default)

// Cold-start voice playback without an Activity: the native side starts
// "CarWithHeadlessBoot" from CarWithHeadlessService; the task runs core init
// and the queued car commands. No-op when the task never fires.
AppRegistry.registerHeadlessTask('CarWithHeadlessBoot', () => carWithHeadlessTask)
