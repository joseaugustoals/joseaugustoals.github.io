// Planos alimentares do FitCoach. Os cardápios dos nutricionistas do José entram aqui.
// Cada item: [nome exato do alimento em foods.js, quantidade, índice da medida (-1 = gramas)].
export const MEAL_PLANS = [
  {
    id: 'sugerido',
    name: 'Plano sugerido',
    note: 'Exemplo montado pelo FitCoach (~1.650 kcal, rico em proteína). Vai ser trocado pelos cardápios do seu nutricionista.',
    meals: {
      'Café da manhã': [
        { name: 'Pão com ovos mexidos e mamão', items: [['Pão francês', 1, 0], ['Ovo mexido', 2, 0], ['Mamão papaia', 1, 0], ['Café sem açúcar', 1, 1]] },
        { name: 'Tapioca de frango com queijo', items: [['Tapioca (goma hidratada)', 1, 0], ['Frango desfiado', 2, 0], ['Queijo minas frescal', 1, 0], ['Café sem açúcar', 1, 1]] },
        { name: 'Iogurte com aveia, banana e whey', items: [['Iogurte natural integral', 1, 0], ['Aveia em flocos', 2, 0], ['Banana prata', 1, 0], ['Whey protein', 1, 0]] },
      ],
      'Lanche da manhã': [
        { name: 'Maçã com castanha-do-pará', items: [['Maçã', 1, 0], ['Castanha-do-pará', 2, 0]] },
        { name: 'Iogurte grego', items: [['Iogurte grego natural', 1, 0]] },
        { name: 'Banana com pasta de amendoim', items: [['Banana prata', 1, 0], ['Pasta de amendoim', 1, 0]] },
      ],
      'Almoço': [
        { name: 'Arroz, feijão, frango e salada', items: [['Arroz branco cozido', 4, 0], ['Feijão carioca cozido', 1, 0], ['Peito de frango grelhado', 1, 0], ['Alface', 1, 0], ['Tomate', 1, 0], ['Azeite de oliva', 1, 1]] },
        { name: 'Arroz integral, feijão preto e patinho', items: [['Arroz integral cozido', 4, 0], ['Feijão preto cozido', 1, 0], ['Patinho grelhado', 1, 0], ['Alface', 1, 0], ['Cenoura crua', 2, 0], ['Azeite de oliva', 1, 1]] },
        { name: 'Batata-doce, tilápia e brócolis', items: [['Batata-doce cozida', 1, 0], ['Tilápia grelhada', 1, 0], ['Feijão carioca cozido', 1, 0], ['Brócolis cozido', 3, 0], ['Azeite de oliva', 1, 1]] },
      ],
      'Lanche da tarde': [
        { name: 'Whey com leite e banana', items: [['Whey protein', 1, 0], ['Leite desnatado', 1, 0], ['Banana prata', 1, 0]] },
        { name: 'Sanduíche integral de cottage e peito de peru', items: [['Pão de forma integral', 2, 0], ['Queijo cottage', 2, 0], ['Peito de peru', 2, 0]] },
        { name: 'Ovos cozidos com mexerica', items: [['Ovo cozido', 2, 0], ['Mexerica / tangerina', 1, 0]] },
      ],
      'Jantar': [
        { name: 'Arroz, feijão, carne moída e abobrinha', items: [['Arroz branco cozido', 3, 0], ['Feijão carioca cozido', 1, 0], ['Carne moída cozida', 3, 0], ['Abobrinha cozida', 3, 0], ['Azeite de oliva', 1, 1]] },
        { name: 'Ovos mexidos com pão integral e salada', items: [['Ovo mexido', 3, 0], ['Pão de forma integral', 1, 0], ['Alface', 1, 0], ['Tomate', 1, 0]] },
        { name: 'Sopa de legumes com frango', items: [['Sopa de legumes', 1, 0], ['Frango desfiado', 3, 0]] },
      ],
    },
  },
];
