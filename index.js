const { Client, GatewayIntentBits, REST, Routes, SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const fs = require('fs');

const config = JSON.parse(fs.readFileSync('config.json'));
const token = config.token;
const client = new Client({ 
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildMessageReactions,
        GatewayIntentBits.GuildMembers
    ] 
});

const ROLES = {
    AZUL: '1347287871593119905',
    VERMELHO: '1347287919282622494',
    SPEC: '1347288108680478780'
};
const HISTORY_CHANNEL_ID = '1347289406712713258';
const maps = ["Dust2", "Mirage", "Inferno", "Overpass", "Nuke", "Vertigo", "Ancient", "Anubis", "Train"];
const activeMatches = new Map();
const signups = new Map();
const commands = [
    new SlashCommandBuilder()
        .setName('sorteio')
        .setDescription('Inicia o processo de inscrição para o mix')
        .setDMPermission(false),
    new SlashCommandBuilder()
        .setName('sortear')
        .setDescription('Sorteia times automaticamente (mínimo 2 jogadores)')
        .setDMPermission(false),
    new SlashCommandBuilder()
        .setName('capitao')
        .setDescription('Inicia escolha por capitães (exige 10 jogadores)')
        .setDMPermission(false),
    new SlashCommandBuilder()
        .setName('finalizar')
        .setDescription('Finaliza uma partida em andamento')
        .addSubcommand(subcommand =>
            subcommand
                .setName('azul')
                .setDescription('Declara o Time Azul como vencedor'))
        .addSubcommand(subcommand =>
            subcommand
                .setName('vermelho')
                .setDescription('Declara o Time Vermelho como vencedor'))
        .setDMPermission(false)
].map(command => command.toJSON());
const rest = new REST({ version: '10' }).setToken(token);

(async () => {
    try {
        await rest.put(
            Routes.applicationCommands(config.clientId),
            { body: commands }
        );
        console.log('✅ Comandos registrados!');
    } catch (error) {
        console.error('❌ Erro ao registrar comandos:', error);
    }
})();

client.once('ready', () => {
    console.log(`✅ Bot online como ${client.user.tag}`);
});

client.on('interactionCreate', async interaction => {
    if (!interaction.isChatInputCommand()) return;

    try {
        const { guild, user, commandName } = interaction;
        if (!guild) return;
        
        switch(commandName) {
            case 'sorteio':
                await handleSorteio(interaction, guild);
                break;
                
            case 'sortear':
                await handleSortear(interaction, guild, user);
                break;
                
            case 'capitao':
                await handleCapitao(interaction, guild, user);
                break;
                
            case 'finalizar':
                await handleFinalizar(interaction, guild, user);
                break;
        }
    } catch (error) {
        console.error('Erro:', error);
        interaction.reply('❌ Ocorreu um erro ao processar o comando!');
    }
});

client.on('messageReactionAdd', async (reaction, user) => {
    if (user.bot) return; 

    console.log(`👍 Reação detectada! Usuário: ${user.username}, Emoji: ${reaction.emoji.name}`); // LOG REACAO

    const signup = signups.get(reaction.message.guild.id);
    if (!signup) {
        console.log("🚨 Nenhum sorteio ativo encontrado!"); // LOG SORTEIO
        return;
    }

    if (signup.messageId === reaction.message.id && reaction.emoji.name === '✅') {
        try {
            await reaction.message.fetch();
            signup.players.add(user.id);
            console.log(`✅ ${user.username} entrou no sorteio! Total de jogadores: ${signup.players.size}`); //LOG ENTRADA
        } catch (error) {
            console.error('Erro ao capturar reação:', error);
        }
    }
});

client.on('messageCreate', async message => {
    if (message.author.bot || !message.guild) return;
    
    const match = activeMatches.get(message.guild.id);
    if (!match) return;

    if (match.selectingCaptains) {
        handleCaptainSelection(message, match);
    }
    else if (match.messageHandler) {
        match.messageHandler(message);
    }
});

client.on('messageCreate', async message => {
    if (message.content === '!debug') {
        const signup = signups.get(message.guild.id);
        if (!signup) return message.reply('❌ Nenhum sorteio em andamento!');
        
        message.reply(`🔍 Jogadores registrados: ${Array.from(signup.players).length}`);
    }
});

async function handleSorteio(interaction, guild) {
    if (activeMatches.has(guild.id)) {
        return interaction.reply('❌ Já existe uma partida em andamento!');
    }
    
    const reply = await interaction.reply({
        content: "🎮 **Sorteio Iniciado!**\nReaja com ✅ para participar!\n\n" +
                "Após as inscrições, use:\n" +
                "`/sortear` - Sorteio automático rápido\n" +
                "`/capitao` - Escolha manual com capitães (10 jogadores)",
        fetchReply: true
    });

    signups.set(guild.id, {
        initiator: interaction.user.id,
        players: new Set(),
        messageId: reply.id
    });

    await reply.react("✅");
}

async function handleSortear(interaction, guild, user) {
    const signup = signups.get(guild.id);
    if (!signup) return interaction.reply('❌ Nenhum sorteio em andamento!');
    if (signup.initiator !== user.id) return interaction.reply('❌ Apenas quem iniciou o sorteio pode usar este comando!');
    
    const players = Array.from(signup.players);
    console.log(`DEBUG: Jogadores registrados: ${players.length}`); // LOG DEBUG

    if (players.length < 2) {
        return interaction.reply(`❌ Mínimo 2 jogadores para sortear! (${players.length} detectado(s))`);
    }
    
    signups.delete(guild.id);
    await startAutoMatch(interaction, players);
}

async function startAutoMatch(interaction, players) {
    const shuffled = shuffleArray(players);
    
    let playing, specs;
    if (shuffled.length > 10) {
        playing = shuffled.slice(0, 10);
        specs = shuffled.slice(10);
    } else {
        playing = shuffled;
        specs = [];
    }
    
    const mid = Math.ceil(playing.length / 2);
    const team1 = playing.slice(0, mid);
    const team2 = playing.slice(mid);
    
    await setupMatch(interaction, team1, team2, specs, 'Sorteio');
    await interaction.reply("🎲 Times sorteados com sucesso!");
}

async function handleCapitao(interaction, guild, user) {
    const signup = signups.get(guild.id);
    if (!signup) return interaction.reply('❌ Nenhum sorteio em andamento!');
    if (signup.initiator !== user.id) return interaction.reply('❌ Apenas quem iniciou o sorteio pode usar este comando!');
    
    const players = Array.from(signup.players);
    if (players.length < 10) return interaction.reply('❌ Necessário pelo menos 10 jogadores para escolher capitães!');
    
    signups.delete(guild.id);
    await startCaptainSelection(interaction, players);
}

async function handleFinalizar(interaction, guild, user) {
    const match = activeMatches.get(guild.id);
    if (!match) return interaction.reply('❌ Nenhuma partida ativa!');
    
    const isAuthorized = user.id === match.initiator || 
                       match.captains.includes(user.id);
    if (!isAuthorized) return interaction.reply('❌ Apenas o iniciador ou capitães podem finalizar!');
    
    await finalizeMatch(interaction, match);
}

async function startAutoMatch(interaction, players) {
    const shuffled = shuffleArray(players);
    const [team1, team2] = splitTeams(shuffled);
    const specs = shuffled.slice(10);
    
    await setupMatch(interaction, team1, team2, specs, 'Sorteio');
    await interaction.reply("🎲 Times sorteados com sucesso!");
}

async function startCaptainSelection(interaction, players) {
    const matchData = {
        initiator: interaction.user.id,
        availablePlayers: shuffleArray(players),
        selectingCaptains: true,
        currentStep: 1,
        captains: [],
        channel: interaction.channel
    };

    activeMatches.set(interaction.guild.id, matchData);
    showCaptainSelectionMenu(interaction.channel, matchData);
}

function showCaptainSelectionMenu(channel, match) {
    const playerList = match.availablePlayers
        .map((id, index) => `**${index + 1}.** <@${id}>`)
        .join('\n');

    channel.send({
        content: `🛠️ **Seleção de Capitães**\n` +
                 `Escolha o ${match.currentStep}º capitão:\n` +
                 `${playerList}\n\n` +
                 `*Digite o número correspondente ao jogador*`
    });
}

function handleCaptainSelection(message, match) {
    if (message.author.id !== match.initiator) return;

    const choice = parseInt(message.content.trim());
    const index = choice - 1;

    if (isNaN(choice) || index < 0 || index >= match.availablePlayers.length) {
        return message.channel.send('❌ Número inválido! Escolha novamente.');
    }

    const selectedCaptain = match.availablePlayers.splice(index, 1)[0];
    match.captains.push(selectedCaptain);

    if (match.currentStep === 1) {
        match.currentStep = 2;
        showCaptainSelectionMenu(message.channel, match);
    } else {
        match.selectingCaptains = false;
        startCaptainMode(message.channel, match);
    }
}

async function startCaptainMode(channel, match) {
    const newMatch = {
        initiator: match.initiator,
        captains: match.captains,
        availablePlayers: match.availablePlayers,
        team1: [match.captains[0]],
        team2: [match.captains[1]],
        currentCaptain: match.captains[0],
        specs: [],
        startTime: Date.now(),
        interval: null,
        embed: null,
        messageHandler: null
    };

    activeMatches.set(channel.guild.id, newMatch);
    
    channel.send(
        `⚔ **Modo Capitães Ativado!**\n` +
        `🟦 Primeiro Capitão: <@${newMatch.captains[0]}>\n` +
        `🟥 Segundo Capitão: <@${newMatch.captains[1]}>`
    );
    nextPickStep(channel, channel.guild.id);
}

async function finalizeMatch(interaction, match) {
    clearInterval(match.interval);
    await clearRoles(interaction.guild, match.team1, match.team2, match.specs);
    
    const historyEmbed = buildHistoryEmbed(match, interaction.options.getSubcommand());
    await sendToHistory(interaction.guild, historyEmbed);
    
    activeMatches.delete(interaction.guild.id);
    await interaction.reply(`✅ Partida finalizada! Vencedor: Time ${interaction.options.getSubcommand()}`);
}

function shuffleArray(array) {
    for (let i = array.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [array[i], array[j]] = [array[j], array[i]];
    }
    return array;
}

function splitTeams(players) {
    const mid = players.length / 2;
    return [players.slice(0, mid), players.slice(mid)];
}

async function setupMatch(interaction, team1, team2, specs, tipo) {
    const chosenMap = maps[Math.floor(Math.random() * maps.length)];
    await assignRoles(interaction.guild, team1, team2, specs);
    
    const matchData = {
        initiator: interaction.user.id,
        captains: [],
        team1: team1,
        team2: team2,
        specs: specs,
        startTime: Date.now(),
        interval: null,
        embed: createMatchEmbed(team1, team2, chosenMap, tipo)
    };

    const message = await interaction.channel.send({ embeds: [matchData.embed] });
    matchData.interval = setInterval(() => updateEmbed(message, matchData), 60000);
    activeMatches.set(interaction.guild.id, matchData);
}

async function assignRoles(guild, team1, team2, specs) {
    const processRole = async (userId, roleId) => {
        try {
            const member = await guild.members.fetch(userId);
            await member.roles.remove([ROLES.AZUL, ROLES.VERMELHO, ROLES.SPEC]);
            if (roleId) await member.roles.add(roleId);
        } catch (error) {
            console.error(`Erro em ${userId}:`, error.message);
        }
    };

    await Promise.all([
        ...team1.map(id => processRole(id, ROLES.AZUL)),
        ...team2.map(id => processRole(id, ROLES.VERMELHO)),
        ...specs.map(id => processRole(id, ROLES.SPEC))
    ]);
}

async function clearRoles(guild, team1, team2, specs) {
    const allPlayers = [...team1, ...team2, ...specs];
    await Promise.all(allPlayers.map(id => 
        guild.members.fetch(id)
            .then(member => member.roles.remove([ROLES.AZUL, ROLES.VERMELHO, ROLES.SPEC]))
            .catch(console.error)
    ));
}

function createMatchEmbed(team1, team2, map, tipo) {
    return new EmbedBuilder()
        .setColor('#2b2d31')
        .setTitle('🎮 Partida em Andamento')
        .setFields(
            { name: '🟦 Time Azul', value: team1.map(id => `<@${id}>`).join('\n') || 'Nenhum', inline: true },
            { name: '🟥 Time Vermelho', value: team2.map(id => `<@${id}>`).join('\n') || 'Nenhum', inline: true },
            { name: '\u200B', value: '\u200B' },
            { name: '🗺️ Mapa', value: map, inline: true },
            { name: '⏳ Tempo', value: '00:00:00', inline: true },
            { name: '📝 Tipo', value: tipo, inline: true }
        )
        .setTimestamp();
}

function buildHistoryEmbed(match, winner) {
    return new EmbedBuilder(match.embed.data)
        .setTitle('🏆 Partida Finalizada')
        .setColor(winner === 'azul' ? '#0099ff' : '#ff0000')
        .spliceFields(4, 1, { 
            name: '⏱️ Duração', 
            value: formatDuration(Date.now() - match.startTime), 
            inline: true 
        })
        .addFields({ 
            name: '🏅 Vencedor', 
            value: `Time ${winner.charAt(0).toUpperCase() + winner.slice(1)}`,
            inline: true 
        });
}

async function sendToHistory(guild, embed) {
    try {
        const channel = await guild.channels.fetch(HISTORY_CHANNEL_ID);
        await channel.send({ embeds: [embed] });
    } catch (error) {
        console.error('Erro ao enviar para histórico:', error);
    }
}

function formatDuration(ms) {
    const totalSeconds = Math.floor(ms / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    return [hours, minutes, seconds]
        .map(v => v.toString().padStart(2, '0'))
        .join(':');
}

async function updateEmbed(message, matchData) {
    const newEmbed = new EmbedBuilder(matchData.embed.data)
        .spliceFields(4, 1, {
            name: '⏳ Tempo',
            value: formatDuration(Date.now() - matchData.startTime),
            inline: true
        });

    try {
        await message.edit({ embeds: [newEmbed] });
        matchData.embed = newEmbed;
    } catch (error) {
        console.error('Erro ao atualizar embed:', error);
    }
}

function nextPickStep(channel, guildId) {
    const match = activeMatches.get(guildId);
    if (!match) return;

    if (match.team1.length + match.team2.length >= 10 || match.availablePlayers.length === 0) {
        const specs = [...match.availablePlayers, ...match.specs];
        const chosenMap = maps[Math.floor(Math.random() * maps.length)];
        const embed = createMatchEmbed(match.team1, match.team2, chosenMap, 'Capitães');
        
        channel.send({ embeds: [embed] }).then(message => {
            match.embed = embed;
            match.specs = specs;
            match.interval = setInterval(() => updateEmbed(message, match), 60000);
        });
        return;
    }

    const availableList = match.availablePlayers
        .map((id, index) => `**${index + 1}.** <@${id}>`)
        .join('\n');

    const currentCaptain = match.currentCaptain;
    const currentTeam = currentCaptain === match.captains[0] ? 'Azul' : 'Vermelho';

    channel.send(
        `**<@${currentCaptain}> (Time ${currentTeam})**, escolha um jogador:\n` +
        `${availableList}\n\n` +
        `*Digite o número correspondente ao jogador*`
    );

    match.messageHandler = (message) => {
        if (message.author.id !== currentCaptain) {
            return channel.send("⚠️ Apenas o capitão atual pode escolher!");
        }

        const choice = parseInt(message.content.trim());
        const index = choice - 1;

        if (isNaN(choice) || index < 0 || index >= match.availablePlayers.length) {
            return channel.send("❌ Número inválido! Use um número da lista.");
        }

        const selected = match.availablePlayers.splice(index, 1)[0];
        if (currentCaptain === match.captains[0]) {
            match.team1.push(selected);
            match.currentCaptain = match.captains[1];
        } else {
            match.team2.push(selected);
            match.currentCaptain = match.captains[0];
        }

        match.messageHandler = null;
        nextPickStep(channel, guildId);
    };
}

client.login(token);