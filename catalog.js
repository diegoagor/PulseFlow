// Catálogo de ejercicios y planes listos. Editalo libremente: los ejercicios se guardan por nombre.
window.PF_EJ = {
  'Pecho': ['Press banca con barra', 'Press banca en máquina', 'Press inclinado con mancuernas', 'Press de pecho en máquina', 'Aperturas en polea', 'Aperturas en máquina (pec deck)', 'Fondos en paralelas'],
  'Espalda': ['Jalón al pecho', 'Dominadas', 'Remo sentado', 'Remo en máquina', 'Remo con barra', 'Remo con mancuerna', 'Pullover en polea', 'Peso muerto'],
  'Hombros': ['Press hombro máquina', 'Press militar con barra', 'Press de hombro con mancuernas', 'Elevaciones laterales', 'Elevaciones laterales en polea', 'Face pull', 'Pájaros en máquina'],
  'Brazos': ['Curl bíceps polea', 'Curl con barra', 'Curl con mancuernas', 'Curl martillo', 'Tríceps polea', 'Extensión de tríceps sobre la cabeza', 'Press francés'],
  'Piernas': ['Prensa de piernas', 'Sentadilla con barra', 'Sentadilla hack', 'Extensión de cuádriceps', 'Curl femoral sentado', 'Curl femoral tumbado', 'Peso muerto rumano', 'Hip thrust', 'Zancadas con mancuernas', 'Abductores en máquina', 'Aductores en máquina', 'Elevación de gemelos'],
  'Core': ['Crunch en polea', 'Crunch en máquina', 'Elevación de piernas colgado', 'Plancha'],
  'Cardio': ['Cinta', 'Bicicleta estática', 'Elíptica', 'Remo ergómetro']
};
window.PF_PLANES = [
  { id: 'ul', nombre: 'Upper/Lower · 4 días', desc: 'Torso y pierna alternados, 2 veces por semana cada uno.', dias: [
    ['Upper A', [['Press banca en máquina', 4, 8], ['Remo sentado', 4, 10], ['Press hombro máquina', 3, 10], ['Jalón al pecho', 3, 10], ['Curl bíceps polea', 3, 12], ['Tríceps polea', 3, 12]]],
    ['Lower A', [['Prensa de piernas', 4, 10], ['Extensión de cuádriceps', 3, 12], ['Curl femoral sentado', 3, 12], ['Hip thrust', 3, 10], ['Elevación de gemelos', 3, 15]]],
    ['Upper B', [['Press inclinado con mancuernas', 3, 10], ['Remo en máquina', 3, 10], ['Elevaciones laterales', 3, 15], ['Jalón al pecho', 3, 10], ['Face pull', 3, 15], ['Curl martillo', 3, 12]]],
    ['Lower B', [['Peso muerto rumano', 3, 8], ['Sentadilla hack', 3, 10], ['Curl femoral tumbado', 3, 12], ['Abductores en máquina', 3, 15], ['Elevación de gemelos', 3, 15], ['Crunch en polea', 3, 15]]]
  ] },
  { id: 'fb', nombre: 'Full body · 3 días', desc: 'Todo el cuerpo en cada sesión. Para empezar o con poco tiempo.', dias: [
    ['Full body A', [['Prensa de piernas', 3, 10], ['Press banca en máquina', 3, 8], ['Remo sentado', 3, 10], ['Elevaciones laterales', 2, 15], ['Plancha', 3, 1]]],
    ['Full body B', [['Peso muerto rumano', 3, 8], ['Press hombro máquina', 3, 10], ['Jalón al pecho', 3, 10], ['Zancadas con mancuernas', 2, 10], ['Crunch en polea', 3, 15]]],
    ['Full body C', [['Sentadilla hack', 3, 10], ['Press inclinado con mancuernas', 3, 10], ['Remo en máquina', 3, 10], ['Curl femoral sentado', 2, 12], ['Face pull', 2, 15]]]
  ] },
  { id: 'ppl', nombre: 'Push/Pull/Pierna · 3 días', desc: 'Empuje, tirón y pierna.', dias: [
    ['Push', [['Press banca con barra', 4, 8], ['Press inclinado con mancuernas', 3, 10], ['Press hombro máquina', 3, 10], ['Elevaciones laterales', 3, 15], ['Tríceps polea', 3, 12]]],
    ['Pull', [['Jalón al pecho', 3, 10], ['Remo con barra', 3, 8], ['Remo sentado', 3, 10], ['Face pull', 3, 15], ['Curl con barra', 3, 10]]],
    ['Pierna', [['Sentadilla con barra', 4, 6], ['Peso muerto rumano', 3, 8], ['Prensa de piernas', 3, 10], ['Curl femoral sentado', 3, 12], ['Elevación de gemelos', 3, 15]]]
  ] }
];
