/* Tipos de marca (compartido por el mapa y la administración).
   Si se cambian las claves, actualizar también TYPES en api.php. */
window.EXPLORA_TYPES = {
  limpieza:      { name: 'Limpieza y residuos',  hint: 'Basura, contenedores, suciedad, pintadas', color: '#e8a400', icon: '🗑️' },
  accesibilidad: { name: 'Accesibilidad',        hint: 'Aceras rotas, escalones, sin rampa',        color: '#1e6fd9', icon: '♿' },
  mobiliario:    { name: 'Mobiliario urbano',    hint: 'Bancos, farolas, papeleras, señales',       color: '#7b3fb5', icon: '🪑' },
  seguridad:     { name: 'Seguridad y tráfico',  hint: 'Pasos de peatones, iluminación, coches',    color: '#d32f2f', icon: '🚸' },
  verde:         { name: 'Zonas verdes y costa', hint: 'Árboles, parques, jardines, playa',         color: '#2e7d32', icon: '🌳' },
};
