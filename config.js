/* ============================================================
   FRIGO — configuración
   Conectada al proyecto frigo-27072. Estas claves son públicas por
   diseño: lo que protege los datos son las reglas de Firestore.
   ============================================================ */
window.FRIGO = {
  // WhatsApp del local para los pedidos del link: 549 + código de área + número, sin 0 ni 15.
  whatsapp: "5493814164185",
  // Dirección del local: la muestra la página de pedidos cuando el delivery está cerrado.
  direccion: "Juan Urbanc 45, Trancas",
  // Envíos a domicilio y GPS del reparto. Apagados: los pedidos son para pasar a buscar.
  envios: false,
  gps: false,
  // Descuento para quien pide por la página de pedidos (pedir.html). Se apaga solo después de "hasta".
  // Para sacarlo antes: descuentoApp: null
  descuentoApp: { pct: 10, desde: "2026-12-03", hasta: "2026-12-09" },
  firebase: {
    apiKey:     "AIzaSyB-inIgCwkHqhYPvNCjjCt63QFer0P3_FA",
    authDomain: "frigo-27072.firebaseapp.com",
    projectId:  "frigo-27072",
    appId:      "1:337652706402:web:1713b7913c7ad85d23b53b"
  },

  /* Quién es quién.
     rol    "dueño"    ve todo, cambia precios, anula ventas, ve al personal
            "empleado" vende, cierra caja, marca faltantes y ficha su jornada
            "cadete"   solo marca llegada, salida y viajes
     gps    true        registra los viajes con ubicación
     nombre  cómo se lo llama en pantalla (y cómo queda guardado en horarios y ventas)
     corto   (opcional) cómo se lo muestra en la pantalla de turno, ej. "Cami"                                    */
  gente: {
    "benjaes7392@gmail.com": { rol: "dueño",    nombre: "Benja",  gps: false },
    "guegui@frigo.app":      { rol: "empleado", nombre: "Guegui", gps: false },
    "camila@frigo.app":      { rol: "empleado", nombre: "Camila", corto: "Cami", gps: true  },
    "cadete@frigo.app":      { rol: "cadete",   nombre: "Cadete", gps: true  }
  }
};
