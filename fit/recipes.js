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
  {
    id: 'mousse-limao-proteico',
    name: 'Mousse de limão proteico',
    cat: 'doces', emoji: '🍋',
    servings: 1, serving: '1 pote (receita inteira)', time: '5 min + geladeira',
    source: '@nutri.brunojesus (Instagram)',
    ingredients: ['1 copinho de iogurte natural desnatado (~170 g)', '20 g de leite em pó desnatado', '30 g de whey (1 scoop)', '1 pitadinha de sal', 'Suco de 1 limão (por último)'],
    steps: ['Misture o iogurte, o leite em pó, o whey e o sal até ficar liso.', 'Acrescente o suco do limão por último e misture.', 'Leve à geladeira até dar o ponto.'],
    tip: 'Use iogurte de copinho: o caseiro solta soro e não firma. Se o seu whey deixar ralo, coloque mais leite em pó.',
    perServing: { kcal: 275, p: 35, c: 28, f: 2.5 },
  },
  {
    id: 'mousse-limao-leite-po',
    name: 'Mousse de limão de leite em pó',
    cat: 'doces', emoji: '🍋',
    servings: 2, serving: '1/2 da receita (~85 g)', time: '5 min + 1 h de geladeira',
    source: '@karenreceitasfit (Instagram)',
    ingredients: ['100 g de leite em pó desnatado', '20 ml de suco de limão', '50 ml de água', 'Raspas de limão para finalizar'],
    steps: ['Bata todos os ingredientes no liquidificador até formar um creme firme e aveludado.', 'Leve à geladeira por cerca de 1 hora para pegar consistência.', 'Finalize com raspas de limão.'],
    perServing: { kcal: 184, p: 17.5, c: 27, f: 0.5 },
  },
  {
    id: 'bombom-banana-doce-de-leite',
    name: 'Bombom de banana com doce de leite',
    cat: 'doces', emoji: '🍌',
    servings: 6, serving: '1 bombom', time: '10 min + 3 h de freezer',
    source: 'Instagram (Hey!Mu) · valores informados pela autora',
    ingredients: ['6 colheres de sopa de leite em pó desnatado (60 g)', '1 banana média', '6 colheres de sopa de doce de leite sem açúcar', 'Água para dar o ponto', 'Canela a gosto (opcional)'],
    steps: ['Misture o leite em pó com água aos pouquinhos até formar uma caldinha cremosa.', 'Reserve 6 rodelas de banana. Pique o resto em pedacinhos e misture ao creme. Acrescente canela, se quiser.', 'Dilua o doce de leite com um pouquinho de água para ficar mais cremoso.', 'Distribua o creme de banana em 6 forminhas, cubra com o doce de leite e finalize com uma rodela de banana.', 'Leve ao freezer por 3 horas.'],
    tip: 'Use doce de leite sem açúcar (zero). Com doce de leite comum cada bombom passa de 100 kcal.',
    perServing: { kcal: 80, p: 5.5, c: 14, f: 1.2 },
  },
  {
    id: 'gelatina-whey-frutas',
    name: 'Bombom de gelatina com whey e frutas',
    cat: 'doces', emoji: '🍓',
    servings: 4, serving: '1/4 da receita (~3 forminhas)', time: '10 min + 2 h de geladeira',
    source: '@camilazeballos_ (Instagram)',
    ingredients: ['Frutas picadas (~100 g, ex.: morango, uva, kiwi)', '3 colheres de sopa de leite em pó desnatado (~30 g)', '1 scoop de whey protein (30 g; ela usa chocolate branco)', '5 colheres de sopa de água', '1 pacote de gelatina incolor (12 g)'],
    steps: ['Hidrate a gelatina nas 5 colheres de água e dissolva (10 a 15 segundos no micro-ondas).', 'Misture o leite em pó e o whey na gelatina ainda morna até ficar liso.', 'Coloque as frutas picadas nas forminhas de silicone e cubra com o creme.', 'Leve à geladeira por cerca de 2 horas, até firmar.'],
    tip: 'O post só traz os ingredientes. O modo de preparo e o rendimento (4 porções) são uma estimativa. Calculado com leite em pó desnatado.',
    perServing: { kcal: 77, p: 11.3, c: 6.5, f: 0.6 },
  },
  {
    id: 'mousse-pessego',
    name: 'Mousse de pêssego',
    cat: 'doces', emoji: '🍑',
    servings: 10, serving: '1 fatia (1/10 da forma)', time: '15 min + 4 h de geladeira',
    source: '@gui_das_dicas (Instagram)',
    ingredients: ['1 lata de pêssego em calda (escorrido; reserve 2 metades para decorar)', '395 g de leite condensado', '200 g de creme de leite', 'Suco de 1 limão', '1 pacote de gelatina sem sabor, hidratada conforme a embalagem'],
    steps: ['Separe 2 metades de pêssego para decorar.', 'Bata no liquidificador os pêssegos, o leite condensado, o creme de leite e o suco de limão.', 'Junte a gelatina hidratada e dissolvida e bata mais um pouco.', 'Despeje na forma, decore com os pêssegos reservados e leve à geladeira por 4 horas.'],
    tip: 'Não é uma receita fit: leite condensado e creme de leite pesam. Com leite condensado e creme de leite light cada fatia cai para ~140 kcal.',
    perServing: { kcal: 189, p: 4.5, c: 27.6, f: 7.2 },
  },
  {
    id: 'sobremesa-pessego-chocolate-branco',
    name: 'Sobremesa de pêssego com chocolate branco',
    cat: 'doces', emoji: '🍑',
    servings: 12, serving: '1 fatia (1/12 da forma)', time: '20 min + 4 h de geladeira',
    source: '@helenapaula.receitas (Instagram)',
    ingredients: ['1 lata de pêssego em calda (reserve metade da calda e 3 metades de pêssego para decorar)', '1 lata de leite condensado (395 g)', '1 pacote de gelatina sem sabor', '2 caixinhas de creme de leite (400 g)', '3 colheres de sopa de leite em pó', 'Suco de 1 limão', '1 barra de chocolate branco (~80 g)'],
    steps: ['Hidrate e dissolva a gelatina conforme a embalagem.', 'Bata no liquidificador os pêssegos (menos os 3 reservados), metade da calda, o leite condensado, o creme de leite, o leite em pó e o limão.', 'Junte a gelatina e bata mais um pouco. Despeje na forma.', 'Leve à geladeira por 4 horas. Decore com os pêssegos picados e o chocolate branco ralado ou derretido.'],
    tip: 'Sobremesa de festa, nada fit: cada fatia tem ~250 kcal. O post só traz os ingredientes; o modo de preparo é uma estimativa.',
    perServing: { kcal: 250, p: 5, c: 30, f: 12.6 },
  },
];
