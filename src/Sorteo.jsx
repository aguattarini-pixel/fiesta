import { useEffect, useMemo, useState, useCallback, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { llamar, formatoNumero, leerConfig } from './supabase.js'
import { SORTEO_DURACION } from './config.js'
import Rodillos from './Rodillos.jsx'
import { iniciarAudio, tic, frenazo, fanfarria } from './sonidos.js'

// Respaldo local: si se corta internet en la fiesta, el sorteo sigue funcionando
const K_CLAVE = 'fiesta_clave'
const K_LISTA = 'fiesta_participantes'
const K_PEND = 'fiesta_ganadores_pendientes'

const leer = (k, def) => {
  try {
    const v = localStorage.getItem(k)
    return v ? JSON.parse(v) : def
  } catch {
    return def
  }
}
const guardar = (k, v) => {
  try {
    localStorage.setItem(k, JSON.stringify(v))
  } catch {
    /* sin almacenamiento */
  }
}

export default function Sorteo() {
  const [clave, setClave] = useState(() => leer(K_CLAVE, ''))
  const [lista, setLista] = useState(() => leer(K_LISTA, null))
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState('')
  const [sinConexion, setSinConexion] = useState(false)
  const [cfg, setCfg] = useState(null)

  useEffect(() => {
    leerConfig().then(setCfg)
  }, [])

  const cargar = useCallback(async (c) => {
    setCargando(true)
    setError('')
    try {
      const data = await llamar('sorteo_participantes', { p_clave: c }, 2)
      // Conserva ganadores marcados acá que todavía no se pudieron subir
      const pend = leer(K_PEND, [])
      const final = data.map((p) => {
        const pe = pend.find((x) => x.numero === p.numero)
        return pe ? { ...p, gano: true, premio: pe.premio } : p
      })
      setLista(final)
      guardar(K_LISTA, final)
      guardar(K_CLAVE, c)
      setSinConexion(false)
    } catch (e) {
      if (/clave incorrecta/i.test(e?.message || '')) {
        setError('Clave incorrecta.')
        setLista(null)
      } else if (leer(K_LISTA, null)) {
        setLista(leer(K_LISTA, null))
        setSinConexion(true)
      } else {
        setError('No se pudo conectar. Revisá internet e intentá de nuevo.')
      }
    } finally {
      setCargando(false)
    }
  }, [])

  // Si ya había entrado antes, recarga la lista al abrir
  useEffect(() => {
    if (clave) cargar(clave)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (cfg && cfg.sorteo_activo === 'no') {
    return (
      <main className="pagina">
        <div className="tarjeta login">
          <h1 className="titulo">SORTEO</h1>
          <hr />
          <p className="texto-grande">El sorteo está desactivado para este evento.</p>
          <p className="texto-suave">Se activa desde el panel, en “Configuración del evento”.</p>
        </div>
      </main>
    )
  }

  if (!lista) {
    return (
      <main className="pagina sorteo">
        <form
          className="tarjeta login"
          onSubmit={(e) => {
            e.preventDefault()
            if (clave.trim()) cargar(clave.trim())
          }}
        >
          <h1 className="titulo">SORTEO</h1>
          <p className="subtitulo">FIESTA DE FIN DE AÑO</p>
          <hr />
          <label className="etiqueta" htmlFor="clave">Clave del sorteo</label>
          <input
            id="clave"
            className="campo"
            type="password"
            value={clave}
            onChange={(e) => {
              setClave(e.target.value)
              setError('')
            }}
          />
          {error && <p className="error">{error}</p>}
          <button className="boton" disabled={cargando}>{cargando ? 'CARGANDO…' : 'ENTRAR'}</button>
        </form>
      </main>
    )
  }

  return (
    <Tablero
      lista={lista}
      setLista={setLista}
      clave={clave}
      sinConexion={sinConexion}
      setSinConexion={setSinConexion}
      recargar={() => cargar(clave)}
      cargando={cargando}
      titulo={cfg?.titulo || 'FIESTA'}
    />
  )
}

function Tablero({ lista, setLista, clave, sinConexion, setSinConexion, recargar, cargando, titulo }) {
  const [giro, setGiro] = useState(0)
  const [numero, setNumero] = useState('000')
  const [actual, setActual] = useState(null) // participante sorteado
  const [mostrarGanador, setMostrarGanador] = useState(false)
  const [girando, setGirando] = useState(false)
  const [confeti, setConfeti] = useState(0)
  const [tiempos, setTiempos] = useState({ paradas: [4000, 7000, 10000], vueltas: [4, 7, 10] })

  // Mientras llega gente a la fiesta, la lista se actualiza sola cada 30 segundos
  const girandoRef = useRef(false)
  girandoRef.current = girando
  useEffect(() => {
    const t = setInterval(() => {
      if (!girandoRef.current) recargar()
    }, 30000)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const disponibles = useMemo(() => lista.filter((p) => !p.gano), [lista])
  const ganadores = useMemo(() => lista.filter((p) => p.gano).reverse(), [lista])

  // Reintenta subir ganadores pendientes cada 20 segundos
  useEffect(() => {
    const subir = async () => {
      const pend = leer(K_PEND, [])
      if (!pend.length) return
      const quedan = []
      for (const g of pend) {
        try {
          await llamar('sorteo_registrar_ganador', { p_clave: clave, p_numero: g.numero, p_premio: g.premio }, 1)
        } catch {
          quedan.push(g)
        }
      }
      guardar(K_PEND, quedan)
      setSinConexion(quedan.length > 0)
    }
    subir()
    const t = setInterval(subir, 20000)
    return () => clearInterval(t)
  }, [clave, setSinConexion])

  const sortear = useCallback(() => {
    if (girando || !disponibles.length) return
    iniciarAudio()
    // Duración al azar entre el mínimo y el máximo; los rodillos frenan al 40 %, 70 % y 100 % del total
    const total = SORTEO_DURACION.minimo + Math.random() * (SORTEO_DURACION.maximo - SORTEO_DURACION.minimo)
    const partes = [0.4, 0.7, 1]
    setTiempos({
      paradas: partes.map((p) => Math.round(total * p)),
      vueltas: partes.map((p) => Math.max(3, Math.round((total / 1000) * p))),
    })
    const elegido = disponibles[Math.floor(Math.random() * disponibles.length)]
    setActual(elegido)
    setMostrarGanador(false)
    setNumero(formatoNumero(elegido.numero))
    setGirando(true)
    setGiro((g) => g + 1)
  }, [girando, disponibles])

  // Barra espaciadora o Enter para sortear (cómodo con un control remoto o teclado)
  useEffect(() => {
    const tecla = (e) => {
      if (e.target.tagName === 'INPUT') return
      if (e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault()
        sortear()
      }
    }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [sortear])

  async function terminar() {
    setGirando(false)
    setMostrarGanador(true)
    setConfeti((c) => c + 1)
    fanfarria()
    const g = actual
    const nueva = lista.map((p) => (p.numero === g.numero ? { ...p, gano: true } : p))
    setLista(nueva)
    guardar(K_LISTA, nueva)
    try {
      await llamar('sorteo_registrar_ganador', { p_clave: clave, p_numero: g.numero, p_premio: null }, 2)
    } catch {
      guardar(K_PEND, [...leer(K_PEND, []), { numero: g.numero, premio: null }])
      setSinConexion(true)
    }
  }

  function pantallaCompleta() {
    if (document.fullscreenElement) document.exitFullscreen?.()
    else document.documentElement.requestFullscreen?.()
  }

  return (
    <main className="sorteo-pantalla">
      <Confeti disparo={confeti} />
      <div className="sorteo-barra">
        {sinConexion && <span className="sin-conexion">Sin conexión: se guarda en esta compu</span>}
      </div>

      <div className="sorteo-centro">
        <h1 className="titulo grande">{titulo}</h1>
        <p className="subtitulo">SORTEO DE FIN DE AÑO</p>

        <Rodillos
          numero={numero}
          giro={giro}
          paradas={tiempos.paradas}
          vueltas={tiempos.vueltas}
          alTerminar={terminar}
          alFrenar={frenazo}
          alTic={tic}
          grande
        />

        <div className="ganador-zona">
          <AnimatePresence mode="wait">
            {mostrarGanador && actual ? (
              <motion.div
                key={'g' + actual.numero}
                initial={{ opacity: 0, scale: 0.6, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                transition={{ type: 'spring', stiffness: 160, damping: 14 }}
              >
                <p className="ganador-nombre">{actual.nombre}</p>
                <p className="ganador-area">{actual.area}</p>
              </motion.div>
            ) : girando ? (
              <motion.p key="girando" className="texto-suave" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                Mucha suerte…
              </motion.p>
            ) : null}
          </AnimatePresence>
        </div>

        <motion.button
          className="boton boton-sortear"
          onClick={sortear}
          disabled={girando || !disponibles.length}
          whileHover={{ scale: 1.03 }}
          whileTap={{ scale: 0.96 }}
        >
          {!disponibles.length ? 'YA SALIERON TODOS' : girando ? 'GIRANDO…' : 'SORTEAR'}
        </motion.button>
      </div>

      {ganadores.length > 0 && (
        <aside className="lista-ganadores">
          <p className="etiqueta">Ganadores</p>
          <AnimatePresence initial={false}>
            {ganadores.slice(0, MOSTRAR_GANADORES).map((g, i) => (
              <motion.div
                layout
                className="fila-ganador"
                key={g.numero}
                initial={{ opacity: 0, y: -12 }}
                animate={{ opacity: 1 - i * (0.8 / MOSTRAR_GANADORES), y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.5 }}
              >
                <span>{ganadores.length - i}. {g.nombre}</span>
                <span className="num">{formatoNumero(g.numero)}</span>
              </motion.div>
            ))}
          </AnimatePresence>
        </aside>
      )}
    </main>
  )
}

// Cuántos ganadores se ven abajo (los más viejos se van difuminando).
// La lista completa está en el panel y en el Excel.
const MOSTRAR_GANADORES = 5

// Confeti: cantidad de papelitos y cuánto tardan en caer (segundos)
const CONFETI_CANTIDAD = 260
const CONFETI_DURACION_MIN = 4
const CONFETI_DURACION_EXTRA = 3

const COLORES = ['#E9C46A', '#F4D98B', '#C9A24A', '#FFFFFF']

function Confeti({ disparo }) {
  const piezas = useMemo(
    () =>
      Array.from({ length: disparo ? CONFETI_CANTIDAD : 0 }, (_, i) => ({
        id: `${disparo}-${i}`,
        x: Math.random() * 100,
        tam: 6 + Math.random() * 8,
        color: COLORES[i % COLORES.length],
        demora: Math.random() * 2.5,
        dur: CONFETI_DURACION_MIN + Math.random() * CONFETI_DURACION_EXTRA,
        giro: (Math.random() - 0.5) * 720,
        deriva: (Math.random() - 0.5) * 200,
        redondo: Math.random() > 0.6,
      })),
    [disparo]
  )
  return (
    <div className="confeti" aria-hidden="true">
      {piezas.map((p) => (
        <motion.span
          key={p.id}
          style={{
            left: `${p.x}%`,
            width: p.tam,
            height: p.redondo ? p.tam : p.tam * 0.45,
            background: p.color,
            borderRadius: p.redondo ? '50%' : 2,
          }}
          initial={{ y: -40, x: 0, rotate: 0, opacity: 1 }}
          animate={{ y: '110vh', x: p.deriva, rotate: p.giro, opacity: [1, 1, 0] }}
          transition={{ duration: p.dur, delay: p.demora, ease: 'easeIn' }}
        />
      ))}
    </div>
  )
}
