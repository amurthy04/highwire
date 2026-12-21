import {Game,loading} from './game/game'
import {el} from './ui/icons'
import {restore,store} from './game/records'
el('retry').onclick=()=>location.reload()
el('lighter').onclick=()=>{
  const b=restore()
  b.settings.quality='low'
  store(b)
  const url=new URL(location.href)
  url.searchParams.delete('quality')
  location.href=url.href
}
async function run(){
  try{
    loading(.01,'Starting Highwire')
    const game=new Game()
    if(import.meta.env.DEV)Object.assign(window,{highwire:game})
    await game.start()
  }catch(e) {
    console.error('Could not start game',e)
    el('retry').hidden=el('lighter').hidden=false
    el('load-status').textContent=e instanceof Error?e.message:'The game could not start. Please try again.'
  }
}
void run()
