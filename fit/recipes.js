// Receitas do FitCoach. O José manda as fotos de receitas na conversa com o Claude, e elas entram aqui.
// Valores nutricionais por porção, calculados pelos ingredientes (Tabela TACO / USDA), aproximados.
//
// Formato de cada receita:
// {
//   id: 'bolo-de-banana-fit',          // único, sem espaços
//   name: 'Bolo de banana fit',
//   cat: 'doces' | 'refeicoes' | 'cafe' | 'lanches',
//   emoji: '🍌',
//   servings: 8,                        // quantas porções a receita rende
//   serving: '1 fatia (70 g)',          // o que é 1 porção
//   time: '40 min',                     // opcional
//   source: '',                         // opcional: de onde veio (perfil, site)
//   ingredients: ['3 bananas maduras', '2 ovos', ...],
//   steps: ['Amasse as bananas...', ...],
//   tip: '',                            // opcional
//   perServing: { kcal: 150, p: 5, c: 22, f: 4 },
//   items: [ { name, portion, kcal, protein_g, carbs_g, fat_g }, ... ]  // opcional: ingredientes de 1 porção
// }

export const RECIPE_CATS = [
  ['doces', '🍰', 'Doces e sobremesas'],
  ['refeicoes', '🍽️', 'Refeições'],
  ['cafe', '☕️', 'Café da manhã'],
  ['lanches', '⚡', 'Lanches rápidos'],
];

export const RECIPES = [
];
