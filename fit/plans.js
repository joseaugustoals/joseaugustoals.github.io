// Planos alimentares do FitCoach, montados a partir dos cardápios dos nutricionistas do José.
// Cada item: [nome exato do alimento em foods.js, quantidade, índice da medida (-1 = gramas)].
const G = -1;
export const MEAL_PLANS = [
  {
    id: 'nutris',
    name: 'Plano dos nutricionistas',
    note: 'Opções 1 e 2: cardápio do programa de emagrecimento (nutricionista 1). Opção 3: dieta flexível (nutricionista 2), que permite trocar alimentos pela lista de substituições. Meta de líquido: 3,5 L por dia.',
    labels: { 'Outros': 'Ceia (opcional)' },
    meals: {
      'Café da manhã': [
        { name: 'Ovos, pão integral, banana e chia', src: 'Nutricionista 1 · opção 1', items: [['Ovo cozido', 100, G], ['Pão de forma integral', 25, G], ['Banana prata', 90, G], ['Chia', 5, G], ['Farelo de aveia', 10, G], ['Requeijão light', 10, G]] },
        { name: 'Panqueca de banana com whey e morangos', src: 'Nutricionista 1 · opção 2', items: [['Whey protein', 60, G], ['Chia', 4, G], ['Banana prata', 90, G], ['Farelo de aveia', 10, G], ['Ovo cozido', 50, G], ['Morango', 50, G]] },
        { name: 'Claras, gemas, aveia e mamão', src: 'Nutricionista 2', items: [['Clara de ovo', 2, 0], ['Gema de ovo', 2, 0], ['Aveia em flocos', 20, G], ['Mamão papaia', 200, G]] },
      ],
      'Lanche da manhã': [
        { name: 'Whey com leite em pó', src: 'Nutricionista 1 · opção 1', items: [['Whey protein', 30, G], ['Leite em pó desnatado', 10, G]] },
        { name: 'Iogurte proteico zero', src: 'Nutricionista 1 · opção 2', items: [['Iogurte proteico zero (tipo Triplo Zero)', 150, G]] },
      ],
      'Almoço': [
        { name: 'Arroz, feijão, carne moída e salada', src: 'Nutricionista 1 · opção 1', items: [['Arroz branco cozido', 60, G], ['Feijão carioca cozido', 20, G], ['Carne moída cozida', 150, G], ['Alface', 40, G], ['Azeite de oliva', 4, G], ['Legumes variados (tomate, cenoura, beterraba)', 80, G]] },
        { name: 'Purê, tilápia, ervilha e salada', src: 'Nutricionista 1 · opção 2', items: [['Purê de batata', 100, G], ['Tilápia grelhada', 200, G], ['Ervilha', 30, G], ['Alface', 120, G], ['Azeite de oliva', 4, G]] },
        { name: 'Frango ou patinho, arroz e vegetais', src: 'Nutricionista 2', items: [['Peito de frango grelhado', 150, G], ['Arroz branco cozido', 100, G], ['Azeite de oliva', 8, G], ['Legumes variados (tomate, cenoura, beterraba)', 200, G]] },
      ],
      'Lanche da tarde': [
        { name: 'Bananas com whey e farelo de aveia', src: 'Nutricionista 1 · opção 1', items: [['Banana prata', 180, G], ['Leite em pó desnatado', 10, G], ['Farelo de aveia', 10, G], ['Whey protein', 30, G]] },
        { name: 'Pão integral, ovos, requeijão e uvas', src: 'Nutricionista 1 · opção 2', items: [['Pão de forma integral', 25, G], ['Requeijão light', 10, G], ['Ovo cozido', 100, G], ['Uva', 55, G]] },
        { name: 'Claras, pão, gema e maçã', src: 'Nutricionista 2', items: [['Clara de ovo', 2, 0], ['Pão francês', 25, G], ['Gema de ovo', 1, 0], ['Maçã', 1, 0]] },
      ],
      'Jantar': [
        { name: 'Wrap integral de carne moída', src: 'Nutricionista 1 · opção 1', items: [['Rap 10 integral (wrap)', 80, G], ['Molho de tomate (passata)', 20, G], ['Carne moída cozida', 100, G], ['Cenoura crua', 10, G], ['Queijo muçarela', 10, G]] },
        { name: 'Batata-doce, frango e legumes', src: 'Nutricionista 1 · opção 2', items: [['Batata-doce cozida', 100, G], ['Frango desfiado', 120, G], ['Legumes variados (tomate, cenoura, beterraba)', 80, G]] },
        { name: 'Frango ou patinho, arroz e vegetais', src: 'Nutricionista 2', items: [['Peito de frango grelhado', 150, G], ['Arroz branco cozido', 50, G], ['Legumes variados (tomate, cenoura, beterraba)', 200, G]] },
      ],
      'Outros': [
        { name: 'Chá de melissa e mingau de aveia', src: 'Nutricionista 1 · opção 1', items: [['Chá sem açúcar (melissa, camomila…)', 150, G], ['Mingau de aveia (com leite desnatado)', 200, G]] },
        { name: 'Chá de camomila e fruta', src: 'Nutricionista 1 · opção 2', items: [['Chá sem açúcar (melissa, camomila…)', 150, G], ['Maçã', 100, G]] },
      ],
    },
    guide: [
      ['Como funciona a opção 3 (dieta flexível)', [
        'Os alimentos são pesados prontos.',
        'As trocas de cada grupo são equivalentes: dá para trocar qualquer alimento por outro da mesma lista.',
        'Preparo: cozido, ensopado, assado ou grelhado.',
        'Pode dividir uma porção: 1 porção de carbo = 50 g de arroz + 75 g de feijão.',
        'Quanto mais variar dentro do grupo, melhor a adesão.',
        'Porções por refeição: café 0,5 proteína + 0,5 carbo + 2 gorduras + 1 fruta · almoço 3 proteínas + 1 carbo + 1 gordura + 200 g de vegetais · lanche 0,5 proteína + 0,5 carbo + 1 gordura + 1 fruta · jantar 3 proteínas + 0,5 carbo + 200 g de vegetais.',
        'Opções 1 e 2: café com carboidrato + leite/derivados + fruta; almoço e jantar com carboidrato + verduras e legumes + leguminosa + proteína.',
      ]],
      ['1 porção de carboidrato', ['Pão qualquer tipo 50 g', 'Biscoito de arroz 30 g', 'Pipoca sem óleo (pronta) 30 g', 'Tapioca ou farinha de mandioca ou milho 30 g', 'Torrada tradicional 40 g', 'Mel 40 g', 'Aveia ou granola zero 40 g', 'Grão-de-bico 70 g', 'Quinoa ou lentilha 80 g', 'Aipim / mandioca 80 g', 'Banana-da-terra 80 g', 'Arroz branco ou integral 100 g', 'Cuscuz 100 g', 'Macarrão integral ou tradicional 100 g', 'Batata-doce 120 g', 'Inhame 120 g', 'Milho verde ou ervilha 130 g', 'Batata inglesa ou baroa 150 g', 'Feijão 150 g', 'Polenta 160 g', 'Abóbora 300 g']],
      ['1 porção de proteína', ['1 Yopro / Italac / Piracanjuba / Itambé Pro+ Whey', '1 Vigor Protein / Ylafrut / Verde Campo Natural Whey', '1 coalhada Fiore Light', '2 coalhadas Fiore zero lactose', '4 fatias de peito de peru ou presunto (com moderação)', '4 claras de ovo', 'Whey protein ou albumina 20 g', 'Queijo de soro de leite (Sensação de Minas) 40 g', 'Proteína de soja texturizada 40 g', 'Peito de frango 50 g', 'Lombo, pernil ou filé-mignon suíno 50 g', 'Salmão grelhado ou assado 50 g', 'Salmão cru 50 g (5 sashimis)', 'Patinho, músculo, alcatra, acém ou filé-mignon 50 g', 'Sardinha enlatada sem óleo 50 g', 'Tilápia, badejo, dourado, linguado, pescado, cação ou merluza 70 g', 'Atum ao natural em água 80 g', 'Queijo cottage 80 g', 'Iogurte Yorgus grego 130 g', 'Iogurte Veneza zero 250 ml', 'Iogurte LacFree zero açúcar 300 ml', 'Leite desnatado ou zero lactose 300 ml']],
      ['1 porção de fruta', ['1 maçã média', '1 laranja', '1 pera', '2 mexericas, poncãs, ameixas ou nectarinas', 'Geleia de frutas 30 g', 'Mariola, uva-passa, banana-passa, damasco ou tâmara 30 g', 'Banana prata, nanica ou ouro 100 g', 'Jaca 100 g', 'Manga 100 g', 'Uva 120 g', 'Jabuticaba 120 g', 'Kiwi 150 g', 'Blueberry 150 g', 'Pitaya 150 g', 'Goiaba 150 g', 'Abacaxi 150 g', 'Mamão 200 g', 'Pêssego 200 g', 'Amora 200 g', 'Morango 250 g', 'Acerola 250 g', 'Melão 300 g', 'Carambola 300 g', 'Melancia 300 g', 'Suco de uva integral 120 ml', 'Açaí zero açúcar 150 ml', 'Suco de laranja natural 250 ml', 'Água de coco 500 ml']],
      ['1 porção de gordura', ['1 colher de sobremesa de azeite extravirgem', '1 gema de ovo', 'Margarina com sal 10 g', 'Nozes, avelã, amêndoas, castanha-do-pará ou caju 10 g', 'Chia, linhaça ou gergelim 10 g', 'Coco sem açúcar 10 g', 'Pasta de amendoim zero ou amendoim 10 g, ou 1 paçoca', 'Chocolate (70%, ao leite ou branco) 15 g', 'Cacau em pó 100% 20 g', 'Queijo (qualquer tipo) 30 g', 'Abacate ou avocado 50 g', 'Leite de coco ou de castanha 150 ml']],
      ['Alimentos livres', ['Canela em pó e especiarias', 'Café ou chá sem açúcar ou com adoçante', 'Gelatina diet ou geleia de mocotó zero', 'Água com gás, refrigerante zero (com moderação)', 'Suco de limão sem açúcar ou com adoçante, suco clight', 'Ketchup e mostarda zero açúcar', 'Vegetais: alface, rúcula, abobrinha, repolho, acelga, tomate, cebola, alho, alho-poró, jiló, chuchu, quiabo, aipo, aspargos, palmito, cenoura, espinafre, brócolis, berinjela, beterraba, couve-flor, couve, pepino, rabanete, vagem, pimentão e gengibre']],
    ],
  },
];
