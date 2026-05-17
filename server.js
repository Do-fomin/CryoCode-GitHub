const express = require('express');
const app = express();
const PORT = 3000;

const API_KEY = 'vibe_api_e4KtsdO43jxrRBL8FuTcC221K07FGpFa_ff0b91';
const API_BASE = 'https://vibecode.bitrix24.tech/v1';

app.use(express.json());
app.use(express.static('public'));

// Главная страница с дашбордом
app.get('/', (req, res) => {
    res.sendFile(__dirname + '/public/index.html');
});

// API для получения статистики сделок
app.get('/api/deals/stats', async (req, res) => {
    try {
        const { userId, categoryId } = req.query;
        
        // Формируем фильтр
        let filter = {};
        if (userId) {
            filter['ASSIGNED_BY_ID'] = parseInt(userId);
        }
        if (categoryId && categoryId !== 'all') {
            filter['CATEGORY_ID'] = parseInt(categoryId);
        }

        // Получаем все сделки с помощью batch API
        const deals = await fetchAllDeals(filter);
        
        // Считаем права доступа
        const stats = calculatePermissions(deals, userId ? parseInt(userId) : null);
        
        res.json({ success: true, data: stats });
    } catch (error) {
        console.error('Error fetching deals:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// API для получения списка сотрудников
app.get('/api/users', async (req, res) => {
    try {
        const users = await fetchData('users', { limit: 500 });
        // Фильтруем только активных сотрудников
        const activeUsers = users.filter(u => u.active && u.USER_TYPE === 'employee');
        res.json({ success: true, data: activeUsers });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// API для получения воронок (категорий сделок)
app.get('/api/categories', async (req, res) => {
    try {
        const categories = await fetchData('deal-categories', { limit: 50 });
        res.json({ success: true, data: categories });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// Вспомогательная функция для получения всех данных с пагинацией
async function fetchAllDeals(filter = {}) {
    const allDeals = [];
    let limit = 5000; // VibeCode auto-paginates up to 5000 items
    
    const params = new URLSearchParams();
    params.append('limit', limit.toString());
    
    // Добавляем фильтры
    Object.keys(filter).forEach(key => {
        params.append(`filter[${key}]`, filter[key].toString());
    });
    
    const response = await fetch(`${API_BASE}/deals?${params.toString()}`, {
        headers: {
            'X-Api-Key': API_KEY
        }
    });
    
    if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
    }
    
    const result = await response.json();
    
    if (!result.success) {
        throw new Error(result.error?.message || 'Failed to fetch deals');
    }
    
    return result.data || [];
}

// Вспомогательная функция для получения данных
async function fetchData(entity, params = {}) {
    const queryParams = new URLSearchParams(params);
    const response = await fetch(`${API_BASE}/${entity}?${queryParams}`, {
        headers: {
            'X-Api-Key': API_KEY
        }
    });
    
    if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
    }
    
    const result = await response.json();
    
    if (!result.success) {
        throw new Error(result.error?.message || `Failed to fetch ${entity}`);
    }
    
    return result.data || [];
}

// Функция для расчета прав доступа
function calculatePermissions(deals, targetUserId = null) {
    const permissions = {
        total: deals.length,
        view: 0,
        edit: 0,
        delete: 0,
        byUser: {}
    };
    
    // Если указан конкретный пользователь, считаем только для него
    if (targetUserId) {
        const userDeals = deals.filter(d => {
            return d.assignedById === targetUserId || 
                   (d.observers && d.observers.includes(targetUserId)) ||
                   d.createdBy === targetUserId;
        });
        
        permissions.total = userDeals.length;
        permissions.view = userDeals.length; // Все доступные сделки можно просматривать
        permissions.edit = userDeals.filter(d => d.assignedById === targetUserId || d.createdBy === targetUserId).length;
        permissions.delete = userDeals.filter(d => d.createdBy === targetUserId).length; // Только создатель может удалять
    } else {
        // Общая статистика по всем сделкам
        const userStats = {};
        
        deals.forEach(deal => {
            // Определяем пользователей, имеющих доступ к сделке
            const assignedBy = deal.assignedById;
            const createdBy = deal.createdBy;
            const observers = deal.observers || [];
            
            // Создаем запись для каждого пользователя
            [assignedBy, createdBy, ...observers].forEach(userId => {
                if (userId && !userStats[userId]) {
                    userStats[userId] = { view: 0, edit: 0, delete: 0 };
                }
            });
            
            // Права для назначенного пользователя
            if (assignedBy) {
                userStats[assignedBy].view++;
                userStats[assignedBy].edit++;
            }
            
            // Права для создателя
            if (createdBy) {
                if (!userStats[createdBy]) {
                    userStats[createdBy] = { view: 0, edit: 0, delete: 0 };
                }
                userStats[createdBy].view++;
                userStats[createdBy].edit++;
                userStats[createdBy].delete++;
            }
            
            // Права для наблюдателей
            observers.forEach(obsId => {
                if (obsId) {
                    userStats[obsId].view++;
                }
            });
        });
        
        permissions.byUser = userStats;
        
        // Суммируем общие права
        Object.values(userStats).forEach(stats => {
            permissions.view += stats.view;
            permissions.edit += stats.edit;
            permissions.delete += stats.delete;
        });
    }
    
    return permissions;
}

app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
